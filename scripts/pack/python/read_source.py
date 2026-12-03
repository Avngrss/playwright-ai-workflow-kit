"""The Python pack's source reader: facts about test files, read with ast and tokenize, never judged here.

Called once per command from Node (scripts/pack/python/reader.mjs) with every file at once:
stdin  {"files": {"<file>": "<text>"}, "collect": {"functions": […], "classes": […]}}  (texts with \\n line ends;
       collect: pyproject's python_functions / python_classes — the pack's test_ / Test when not given)
stdout {"<file>": <facts>}              (ASCII JSON; lines 1-based, as ast gives them)

Facts of a file: its imports, its module-level assignments, its comments, and every test function (a function
decorated with @test / @test.skip / @test.fixme, or named as python_functions says) with its decorators, the
classes around it (outermost first), whether pytest collects it ("collected": its name matches python_functions and
every class around it python_classes), its steps (`with step("…"):`) and its checks (`expect(…)` / `poll(…)` chains, `expect_screenshot(…)`,
`assert`, `answer_to(…)`, `answers_to(…)`, `answer_to_on(p)(…)`). A value is written as a literal when the source
spells it: {"value": …} for a text or a number, {"items": […]} for a list, {"call": name, "args", "kwargs"} for a
call; anything built in code is {"dynamic": true}. Each keeps "written", the source as written. An f-string keeps
its text with each placeholder as ${…} and is dynamic.

With "gate": true the reader adds each file's "gate" facts, what the pack's gate rules judge (scripts/pack/python/gate/):
its text without comments ("code") and without comments and string contents ("bare"), every statement (one line,
its kind, nesting, the shapes of data it builds), every call, function and class, the attribute names read, the
module-level names, containers and what changes them, docstrings.

With "gate": true the reader adds each file's "gate" facts, what the pack's gate rules judge (scripts/pack/python/gate/):
its text without comments ("code") and without comments and string contents ("bare"), every statement (one line, its
kind, nesting, the shapes of data it builds), every call, function and class, the attribute names read, the
module-level names, and what changes them in place, docstrings.

A file that does not parse is read again with its broken lines put out of the way (each becomes `pass`), so the
rest of it still lists; when even that fails, a line reader finds the tests by their decorators and indentation.
Either way the file's facts say "partial" and the first error.
"""
import ast
import fnmatch
import io
import json
import re
import sys
import tokenize

CHECKS = {"expect", "expect_screenshot", "poll", "answer_to", "answers_to"}
TEST_DECORATOR = re.compile(r"^test(?:\.(skip|fixme))?$")
# What pytest collects (pyproject's python_functions / python_classes); main() sets them from the call.
COLLECT = {"functions": ["test_"], "classes": ["Test"]}


def collects(name, kind):
    """pytest's own matching of a name to python_functions / python_classes: a prefix, or a glob when it has one."""
    return any(name.startswith(option) or (any(char in option for char in "*?[") and fnmatch.fnmatchcase(name, option)) for option in COLLECT[kind])


def dotted(node):
    """`a.b.c` for a name or an attribute chain; None for anything else."""
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = dotted(node.value)
        return f"{base}.{node.attr}" if base else None
    return None


class Reader:
    def __init__(self, text):
        self.text = text
        self.lines = text.split("\n")

    def written(self, node):
        return ast.get_source_segment(self.text, node) or ""

    def literal(self, node):
        written = self.written(node)
        if isinstance(node, ast.Constant) and isinstance(node.value, (str, int, float)) and not isinstance(node.value, bool):
            return {"value": node.value, "written": written}
        if isinstance(node, ast.JoinedStr):
            parts = []
            for part in node.values:
                if isinstance(part, ast.Constant):
                    parts.append(str(part.value))
                else:
                    parts.append("${" + self.written(part.value) + "}")
            return {"value": "".join(parts), "dynamic": True, "written": written}
        if isinstance(node, (ast.List, ast.Tuple)):
            return {"items": [self.literal(item) for item in node.elts], "written": written}
        if isinstance(node, ast.Call):
            return {
                "call": dotted(node.func),
                "args": [self.literal(arg) for arg in node.args],
                "kwargs": {kw.arg: self.literal(kw.value) for kw in node.keywords if kw.arg},
                "written": written,
            }
        return {"dynamic": True, "written": written}

    def decorator(self, node):
        if isinstance(node, ast.Call):
            return {
                "name": dotted(node.func),
                "line": node.lineno,
                "args": [self.literal(arg) for arg in node.args],
                "kwargs": {kw.arg: self.literal(kw.value) for kw in node.keywords if kw.arg},
            }
        return {"name": dotted(node), "line": node.lineno, "args": [], "kwargs": {}}

    def steps(self, function):
        found = []
        for node in ast.walk(function):
            if not isinstance(node, (ast.With, ast.AsyncWith)):
                continue
            for item in node.items:
                call = item.context_expr
                if isinstance(call, ast.Call) and dotted(call.func) == "step" and call.args:
                    title = self.literal(call.args[0])
                    if "value" in title and isinstance(title["value"], str):
                        found.append({"title": title["value"], "dynamic": bool(title.get("dynamic")), "line": node.lineno, "endLine": node.end_lineno, "column": node.col_offset})
                    break
        return sorted(found, key=lambda step: (step["line"], step["column"]))

    @staticmethod
    def check_of(node):
        """The kind of check an expression is — the call its chain starts from — or None."""
        while True:
            if isinstance(node, ast.Call):
                name = dotted(node.func)
                if name in CHECKS:
                    return name
                if isinstance(node.func, ast.Call) and dotted(node.func.func) == "answer_to_on":
                    return "answer_to_on"
                node = node.func
            elif isinstance(node, (ast.Attribute, ast.Subscript)):
                node = node.value
            else:
                return None

    def checks(self, function):
        found = []
        for node in ast.walk(function):
            if isinstance(node, ast.Assert):
                found.append({"kind": "assert", "line": node.lineno, "endLine": node.end_lineno, "column": node.col_offset})
            elif isinstance(node, (ast.Expr, ast.Assign, ast.AnnAssign, ast.AugAssign, ast.Return)) and node.value is not None:
                kind = self.check_of(node.value)
                if kind:
                    found.append({"kind": kind, "line": node.value.lineno, "endLine": node.value.end_lineno, "column": node.value.col_offset})
        return sorted(found, key=lambda check: (check["line"], check["column"]))

    def test(self, function, scopes):
        decorators = [self.decorator(node) for node in function.decorator_list]
        first = function.decorator_list[0].lineno if function.decorator_list else function.lineno
        return {
            "name": function.name,
            # pytest names a decorated function by its first decorator's line (co_firstlineno); decorators sit at
            # the def's indentation, so the column is the def's.
            "line": first,
            "column": function.col_offset + 1,
            "endLine": function.end_lineno,
            "defLine": function.lineno,
            "decorators": decorators,
            "scopes": scopes,
            "steps": self.steps(function),
            "checks": self.checks(function),
        }

    def tests_in(self, body, scopes):
        found = []
        for node in body:
            if isinstance(node, ast.ClassDef):
                scope = {"name": node.name, "line": node.lineno, "decorators": [self.decorator(each) for each in node.decorator_list]}
                found.extend(self.tests_in(node.body, scopes + [scope]))
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                names = [self.decorator(each)["name"] or "" for each in node.decorator_list]
                named = collects(node.name, "functions")
                if named or any(TEST_DECORATOR.match(name) for name in names):
                    found.append({**self.test(node, scopes), "collected": named and all(collects(scope["name"], "classes") for scope in scopes)})
        return found

    def imports(self, tree):
        found = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                found.extend({"module": alias.name, "level": 0, "names": [], "line": node.lineno} for alias in node.names)
            elif isinstance(node, ast.ImportFrom):
                found.append({"module": node.module or "", "level": node.level, "names": [alias.name for alias in node.names], "line": node.lineno})
        return sorted(found, key=lambda each: each["line"])

    def assignments(self, tree):
        found = []
        for node in tree.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                found.append({"name": node.targets[0].id, "line": node.lineno, "value": self.literal(node.value)})
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None:
                found.append({"name": node.target.id, "line": node.lineno, "value": self.literal(node.value)})
        return found

    def read(self, tree):
        return {"imports": self.imports(tree), "assignments": self.assignments(tree), "tests": self.tests_in(tree.body, [])}


def comments_of(text):
    """Every comment as (line, text after #), from tokenize; past a point it cannot read, a plain scan of the lines."""
    found = []
    last = 0
    try:
        for token in tokenize.generate_tokens(io.StringIO(text).readline):
            last = token.start[0]
            if token.type == tokenize.COMMENT:
                found.append({"line": token.start[0], "text": token.string[1:].strip()})
    except (tokenize.TokenError, IndentationError, SyntaxError):
        for number, line in enumerate(text.split("\n")[last:], start=last + 1):
            match = re.search(r"#(.*)$", line)
            if match and line[: match.start()].count('"') % 2 == 0 and line[: match.start()].count("'") % 2 == 0:
                found.append({"line": number, "text": match.group(1).strip()})
    return found


def indent_of(line):
    return len(line) - len(line.lstrip())


def repaired(text):
    """The text with each line ast cannot read replaced by `pass`, until it parses: (tree, text) — or None."""
    lines = text.split("\n")
    tried = {}
    for _ in range(400):
        try:
            source = "\n".join(lines)
            return ast.parse(source), source
        except SyntaxError as error:
            number = min(max(error.lineno or len(lines), 1), len(lines))
            attempt = tried.get(number, 0)
            tried[number] = attempt + 1
            if attempt == 0:
                lines[number - 1] = " " * indent_of(lines[number - 1]) + "pass"
            elif attempt == 1:
                # The line's own indentation is the error: take the code line above it, inside its block when it opens one.
                above = next((line for line in reversed(lines[: number - 1]) if line.strip() and not line.lstrip().startswith("#")), "")
                lines[number - 1] = " " * (indent_of(above) + (4 if above.rstrip().endswith(":") else 0)) + "pass"
            else:
                return None
    return None


def scanned(text):
    """The tests a line reader finds when ast reads nothing: decorators, the def, its block by indentation."""
    lines = text.split("\n")
    tests = []
    pending = []
    for index, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("@"):
            pending.append(index)
            continue
        match = re.match(r"\s*(?:async\s+)?def\s+(\w+)", line)
        if match:
            decorators = []
            for at in pending:
                expression = lines[at].strip()[1:]
                try:
                    node = ast.parse(expression, mode="eval").body
                    decorators.append(Reader(expression).decorator(node) | {"line": at + 1})
                except SyntaxError:
                    head = re.match(r"([\w.]+)", expression)
                    decorators.append({"name": head.group(1) if head else None, "line": at + 1, "args": [], "kwargs": {}})
            names = [each["name"] or "" for each in decorators]
            named = collects(match.group(1), "functions")
            if named or any(TEST_DECORATOR.match(name) for name in names):
                end = index
                for later in range(index + 1, len(lines)):
                    if lines[later].strip() and not lines[later].lstrip().startswith("#"):
                        if indent_of(lines[later]) <= indent_of(line):
                            break
                        end = later
                first = pending[0] if pending else index
                tests.append({"name": match.group(1), "line": first + 1, "column": indent_of(line) + 1, "endLine": end + 1, "defLine": index + 1, "decorators": decorators, "scopes": [], "steps": [], "checks": [], "collected": named})
        if stripped and not stripped.startswith("#"):
            pending = []
    return {"imports": [], "assignments": [], "tests": tests}


# ── The gate's facts ──────────────────────────────────────────────────────────────────────────────────────────────

LOCATOR_CALLS = {"get_by_role", "get_by_text", "get_by_label", "get_by_placeholder", "get_by_alt_text", "get_by_title", "get_by_test_id", "locator", "filter", "nth", "frame_locator", "and_", "or_"}
LOCATOR_ATTRS = {"first", "last"}
LIST_CALLS = {"map", "filter", "sorted", "sum", "any", "all", "next", "set", "frozenset", "reduce", "min", "max", "reversed"}
LIST_METHODS = {"sort", "keys", "values", "items", "index"}
CONVERT_METHODS = {"upper", "lower", "strip", "lstrip", "rstrip", "split", "rsplit", "join", "replace", "title", "capitalize", "casefold", "zfill", "rjust", "ljust", "format"}
MUTATORS = {"append", "extend", "insert", "update", "add", "setdefault", "pop", "popitem", "remove", "clear", "discard", "sort", "reverse", "appendleft", "extendleft", "popleft"}
CONTAINERS = {"list": "list", "dict": "dict", "set": "set", "defaultdict": "dict", "OrderedDict": "dict", "Counter": "dict", "deque": "list"}
MODEL_BASES = {"BaseModel", "TypedDict", "NamedTuple", "Enum", "IntEnum", "StrEnum", "Protocol", "RootModel"}
TYPE_CALLS = {"TypeVar", "TypedDict", "NewType", "NamedTuple", "ParamSpec", "TypeAliasType"}
TYPE_NAMES = {"Literal", "Union", "Optional", "Callable", "Annotated", "TypeAlias", "Any", "dict", "list", "tuple", "set", "type"}
COMPOUND = (ast.If, ast.While, ast.For, ast.AsyncFor, ast.With, ast.AsyncWith, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Try)


def last_name(node):
    """The called name's last part: `self.page.goto` → goto."""
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Name):
        return node.id
    return None


def one_line(text, limit=400):
    return re.sub(r"\s+", " ", text).strip()[:limit]


def strip_comments(line):
    return re.sub(r"(^|\s)#.*$", r"\1", line)


def blanked(text):
    """(code, bare): the text with its comments blanked, and with its string contents blanked too — lines kept."""
    lines = text.split("\n")
    code = [list(line) for line in lines]
    bare = [list(line) for line in lines]
    middle = getattr(tokenize, "FSTRING_MIDDLE", -1)
    try:
        for token in tokenize.generate_tokens(io.StringIO(text).readline):
            (start_line, start_col), (end_line, end_col) = token.start, token.end
            if token.type == tokenize.COMMENT:
                for target in (code, bare):
                    row = target[start_line - 1]
                    row[start_col:end_col] = [" "] * (end_col - start_col)
            elif token.type in (tokenize.STRING, middle):
                keep_head = keep_tail = 0
                if token.type == tokenize.STRING:
                    head = re.match(r"[A-Za-z]*('''|\"\"\"|'|\")", token.string)
                    keep_head = len(head.group(0)) if head else 0
                    keep_tail = len(head.group(1)) if head else 0
                for number in range(start_line, end_line + 1):
                    row = bare[number - 1]
                    first = start_col + keep_head if number == start_line else 0
                    last = (end_col - keep_tail) if number == end_line else len(row)
                    for index in range(first, min(last, len(row))):
                        row[index] = " "
    except (tokenize.TokenError, IndentationError, SyntaxError):
        plain = "\n".join(strip_comments(line) for line in lines)
        return plain, plain
    return "\n".join("".join(row) for row in code), "\n".join("".join(row) for row in bare)


def is_literalish(node):
    if isinstance(node, ast.Constant):
        return True
    if isinstance(node, (ast.List, ast.Tuple, ast.Set)):
        return not node.elts
    if isinstance(node, ast.Dict):
        return not node.keys
    return False


def trimmed(value, limit=300):
    """A literal kept small: a long text written in code is cut."""
    if isinstance(value, dict):
        return {key: (inner[:limit] if key == "written" and isinstance(inner, str) else trimmed(inner, limit)) for key, inner in value.items()}
    if isinstance(value, list):
        return [trimmed(each, limit) for each in value]
    return value


class GateReader(Reader):
    """What the gate's rules judge in a file (the module docstring lists it)."""

    def __init__(self, text):
        super().__init__(text)
        self.statements = []
        self.calls = []
        self.functions = []
        self.classes = []
        self.attr_reads = set()
        self.mutations = []
        self.globals = []
        self.docstrings = []

    def header(self, node):
        """A compound statement's head as one line: its lines up to its body."""
        body = getattr(node, "body", None)
        first = node.lineno
        start = min([body[0].lineno, *(each.lineno for each in getattr(body[0], "decorator_list", []))]) if isinstance(body, list) and body else None
        if start is not None and start > first:
            return one_line("\n".join(strip_comments(line) for line in self.lines[first - 1 : start - 1]))
        if isinstance(body, list) and body:
            return one_line(self.lines[first - 1][node.col_offset : body[0].col_offset])
        return one_line(self.lines[first - 1][node.col_offset :])

    @staticmethod
    def parts(node):
        """The expressions a statement holds itself, never a nested statement's."""
        if isinstance(node, (ast.If, ast.While)):
            return [node.test]
        if isinstance(node, (ast.For, ast.AsyncFor)):
            return [node.target, node.iter]
        if isinstance(node, (ast.With, ast.AsyncWith)):
            return [item.context_expr for item in node.items]
        if type(node).__name__ == "Match":
            return [node.subject]
        if isinstance(node, COMPOUND) or type(node).__name__ == "TryStar":
            return []
        return [node]

    def shapes(self, node, fn_depth):
        found = set()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and fn_depth >= 1:
            params = [arg.arg for arg in node.args.posonlyargs + node.args.args + node.args.kwonlyargs if arg.arg not in ("self", "cls")]
            if params or node.args.vararg or node.args.kwarg:
                found.add("function")
        parts = self.parts(node)
        funcs = {id(sub.func) for part in parts for sub in ast.walk(part) if isinstance(sub, ast.Call)}
        for part in parts:
            for sub in ast.walk(part):
                if isinstance(sub, ast.Lambda):
                    names = [arg.arg for arg in sub.args.posonlyargs + sub.args.args + sub.args.kwonlyargs]
                    if (names or sub.args.vararg or sub.args.kwarg) and names != ["route"]:
                        found.add("function")
                elif isinstance(sub, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
                    found.add("list")
                elif isinstance(sub, ast.Call):
                    name = sub.func.id if isinstance(sub.func, ast.Name) else None
                    attr = sub.func.attr if isinstance(sub.func, ast.Attribute) else None
                    if name in LIST_CALLS or attr in LIST_METHODS:
                        found.add("list")
                    if attr in CONVERT_METHODS or name == "round":
                        found.add("converted")
                    if name == "cast":
                        found.add("default")
                elif isinstance(sub, ast.Subscript):
                    if isinstance(sub.slice, ast.Slice):
                        found.add("list")
                    if isinstance(sub.value, ast.Call):
                        found.add("picked")
                elif isinstance(sub, ast.Attribute) and isinstance(sub.value, ast.Call) and id(sub) not in funcs:
                    found.add("picked")
                elif isinstance(sub, ast.FormattedValue) and sub.format_spec is not None:
                    found.add("converted")
                elif isinstance(sub, ast.BoolOp) and isinstance(sub.op, ast.Or) and is_literalish(sub.values[-1]):
                    found.add("default")
        return sorted(found)

    def call(self, node, fn):
        return {
            "name": dotted(node.func),
            "attr": last_name(node.func),
            "line": node.lineno,
            "endLine": node.end_lineno,
            "args": len(node.args),
            "kwargs": {kw.arg: trimmed(self.literal(kw.value)) for kw in node.keywords if kw.arg},
            "first": trimmed(self.literal(node.args[0])) if node.args else None,
            "fn": fn,
        }

    def walk(self, body, depth, fn_depth, cls, fn):
        for node in body:
            if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                self.docstrings.append({"line": node.lineno, "endLine": node.end_lineno, "text": node.value.value})
                continue
            compound = isinstance(node, COMPOUND) or type(node).__name__ in ("TryStar", "Match")
            for decorator in getattr(node, "decorator_list", []):
                self.statements.append({"line": decorator.lineno, "endLine": decorator.end_lineno, "text": "@" + one_line(self.written(decorator)), "kind": "decorator", "depth": depth, "fnDepth": fn_depth, "cls": cls, "fn": fn, "shapes": []})
                for sub in ast.walk(decorator):
                    if isinstance(sub, ast.Call):
                        self.calls.append(self.call(sub, fn))
            entry = {
                "line": node.lineno,
                "endLine": node.end_lineno,
                "text": self.header(node) if compound else one_line(self.written(node)),
                "kind": type(node).__name__,
                "depth": depth,
                "fnDepth": fn_depth,
                "cls": cls,
                "fn": fn,
                "shapes": self.shapes(node, fn_depth),
            }
            if isinstance(node, ast.Assert):
                entry["msg"] = node.msg is not None
            if isinstance(node, ast.Try):
                entry["finally"] = bool(node.finalbody)
            self.statements.append(entry)
            for part in self.parts(node):
                for sub in ast.walk(part):
                    if isinstance(sub, ast.Call):
                        self.calls.append(self.call(sub, fn))
            if isinstance(node, ast.Global):
                self.globals.extend({"name": name, "line": node.lineno} for name in node.names)
            if isinstance(node, ast.ClassDef):
                self.classes.append(self.class_of(node))
                self.walk(node.body, depth + 1, fn_depth, node.name, fn)
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                self.functions.append(self.function_of(node, cls, fn_depth))
                self.walk(node.body, depth + 1, fn_depth + 1, cls, node.name)
            else:
                for field in ("body", "orelse", "finalbody"):
                    inner = getattr(node, field, None)
                    if isinstance(inner, list) and inner and isinstance(inner[0], ast.stmt):
                        self.walk(inner, depth + 1, fn_depth, cls, fn)
                for handler in getattr(node, "handlers", None) or []:
                    self.walk(handler.body, depth + 1, fn_depth, cls, fn)
                for case in getattr(node, "cases", None) or []:
                    self.walk(case.body, depth + 1, fn_depth, cls, fn)

    def function_of(self, node, cls, fn_depth):
        decorators = [self.decorator(each) for each in node.decorator_list]
        fixture = None
        for each in decorators:
            name = each["name"] or ""
            if name in ("pytest.fixture", "fixture"):
                scope = each["kwargs"].get("scope", {}).get("value", "function")
                autouse = each["kwargs"].get("autouse", {}).get("written") == "True"
                fixture = {"scope": scope, "autouse": autouse}
        called = sorted({last_name(sub.func) or "" for sub in ast.walk(node) if isinstance(sub, ast.Call)} - {""})
        params = [arg.arg for arg in node.args.posonlyargs + node.args.args + node.args.kwonlyargs]
        body = [each for each in node.body if not (isinstance(each, ast.Expr) and isinstance(each.value, ast.Constant))]
        alias = None
        component = False
        if len(body) == 1 and isinstance(body[0], ast.Return) and body[0].value is not None:
            value = body[0].value
            if isinstance(value, ast.Attribute) and isinstance(value.value, ast.Name) and value.value.id == "self":
                alias = value.attr
            if isinstance(value, ast.Call) and (last_name(value.func) or "")[:1].isupper():
                component = True
        return {
            "name": node.name,
            "line": node.lineno,
            "endLine": node.end_lineno,
            "params": params,
            "decorators": [trimmed(each) for each in decorators],
            "cls": cls,
            "fnDepth": fn_depth,
            "fixture": fixture,
            "calls": called,
            "yields": any(isinstance(sub, (ast.Yield, ast.YieldFrom)) for sub in ast.walk(node)),
            "alias": alias,
            "component": component,
        }

    @staticmethod
    def chain_of(value):
        chain = set()
        walker = value
        while walker is not None:
            if isinstance(walker, ast.Call):
                chain.add(last_name(walker.func) or "")
                walker = walker.func.value if isinstance(walker.func, ast.Attribute) else None
            elif isinstance(walker, ast.Attribute):
                chain.add(walker.attr)
                walker = walker.value
            else:
                break
        return chain

    def class_of(self, node):
        bases = [dotted(base.value if isinstance(base, ast.Subscript) else base) or "" for base in node.bases]
        decorators = [dotted(each.func if isinstance(each, ast.Call) else each) or "" for each in node.decorator_list]
        model = any(base.split(".")[-1] in MODEL_BASES for base in bases) or any(name.split(".")[-1] == "dataclass" for name in decorators)
        init, state, methods, props = [], [], [], []
        for member in node.body:
            if not isinstance(member, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            names = [dotted(each.func if isinstance(each, ast.Call) else each) or "" for each in member.decorator_list]
            if any(name.endswith("property") for name in names):
                info = self.function_of(member, node.name, 1)
                props.append({"name": member.name, "line": member.lineno, "alias": info["alias"], "component": info["component"]})
                continue
            if any(name.endswith((".setter", ".deleter")) for name in names):
                continue
            methods.append({"name": member.name, "line": member.lineno})
            for sub in ast.walk(member):
                if isinstance(sub, ast.Assign):
                    targets = sub.targets
                elif isinstance(sub, (ast.AnnAssign, ast.AugAssign)) and sub.value is not None:
                    targets = [sub.target]
                else:
                    continue
                for target in targets:
                    if not (isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "self"):
                        continue
                    if member.name == "__init__" and not isinstance(sub, ast.AugAssign):
                        value = sub.value
                        alias = value.attr if isinstance(value, ast.Attribute) and isinstance(value.value, ast.Name) and value.value.id == "self" else None
                        component = isinstance(value, ast.Call) and (last_name(value.func) or "")[:1].isupper()
                        locator = bool(self.chain_of(value) & (LOCATOR_CALLS | LOCATOR_ATTRS)) and not component
                        init.append({"attr": target.attr, "line": sub.lineno, "locator": locator, "alias": alias, "component": component})
                    else:
                        state.append({"attr": target.attr, "line": sub.lineno, "method": member.name})
        return {"name": node.name, "line": node.lineno, "endLine": node.end_lineno, "bases": bases, "decorators": decorators, "model": model, "init": init, "props": props, "methods": methods, "state": state}

    @staticmethod
    def module_names(tree):
        found = []
        for node in tree.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                found.append({"name": node.name, "line": node.lineno, "kind": "def"})
            elif isinstance(node, ast.ClassDef):
                found.append({"name": node.name, "line": node.lineno, "kind": "class"})
            elif isinstance(node, (ast.Assign, ast.AnnAssign)) and node.value is not None:
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                value = node.value
                called = (dotted(value.func) or "").split(".")[-1] if isinstance(value, ast.Call) else None
                type_like = (
                    (isinstance(node, ast.AnnAssign) and (dotted(node.annotation) or "").split(".")[-1] == "TypeAlias")
                    or called in TYPE_CALLS
                    or (isinstance(value, ast.Subscript) and (dotted(value.value) or "").split(".")[-1] in TYPE_NAMES)
                    or (isinstance(value, ast.BinOp) and isinstance(value.op, ast.BitOr))
                )
                kind = "list" if isinstance(value, (ast.List, ast.ListComp)) else "dict" if isinstance(value, (ast.Dict, ast.DictComp)) else "set" if isinstance(value, (ast.Set, ast.SetComp)) else CONTAINERS.get(called)
                for target in targets:
                    if isinstance(target, ast.Name):
                        found.append({"name": target.id, "line": node.lineno, "kind": "assign", "typeLike": bool(type_like), "container": kind})
        return found

    def changes(self, tree):
        """Every place a name is changed in place (a mutating method, an item or field set or deleted), and the fields read."""
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name) and node.func.attr in MUTATORS:
                self.mutations.append({"name": node.func.value.id, "line": node.lineno})
            if isinstance(node, (ast.Assign, ast.Delete)):
                targets = node.targets
            elif isinstance(node, (ast.AugAssign, ast.AnnAssign)):
                targets = [node.target]
            else:
                targets = []
            for target in targets:
                if isinstance(target, (ast.Subscript, ast.Attribute)):
                    base = target
                    while isinstance(base, (ast.Subscript, ast.Attribute)):
                        base = base.value
                    if isinstance(base, ast.Name):
                        self.mutations.append({"name": base.id, "line": node.lineno})
            if isinstance(node, ast.Attribute) and isinstance(node.ctx, ast.Load):
                self.attr_reads.add(node.attr)

    def gate(self, tree):
        self.walk(tree.body, 0, 0, None, None)
        self.changes(tree)
        return {
            "statements": self.statements,
            "calls": sorted(self.calls, key=lambda each: (each["line"], each["endLine"])),
            "functions": self.functions,
            "classes": self.classes,
            "attrReads": sorted(self.attr_reads),
            "moduleNames": self.module_names(tree),
            "mutations": self.mutations,
            "globals": self.globals,
            "docstrings": self.docstrings,
        }


EMPTY_GATE = {"statements": [], "calls": [], "functions": [], "classes": [], "attrReads": [], "moduleNames": [], "mutations": [], "globals": [], "docstrings": []}


def gate_facts(text, tree):
    code, bare = blanked(text)
    return {"code": code, "bare": bare, **(GateReader(text).gate(tree) if tree is not None else EMPTY_GATE)}


def facts_of(text, gate=False):
    text = text.lstrip("﻿")
    comments = comments_of(text)
    try:
        tree = ast.parse(text)
        found = {"partial": False, "error": None, "comments": comments, **Reader(text).read(tree)}
        return {**found, "gate": gate_facts(text, tree)} if gate else found
    except SyntaxError as error:
        problem = {"line": error.lineno, "message": error.msg}
    fixed = repaired(text)
    if fixed:
        tree, source = fixed
        found = {"partial": True, "error": problem, "comments": comments, **Reader(source).read(tree)}
        return {**found, "gate": gate_facts(source, tree)} if gate else found
    found = {"partial": True, "error": problem, "comments": comments, **scanned(text)}
    return {**found, "gate": gate_facts(text, None)} if gate else found


def main():
    given = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    gate = bool(given.get("gate"))
    for kind in COLLECT:
        if (given.get("collect") or {}).get(kind):
            COLLECT[kind] = [str(each) for each in given["collect"][kind]]
    facts = {}
    for name, text in given.get("files", {}).items():
        try:
            facts[name] = facts_of(text, gate)
        except (RecursionError, ValueError, MemoryError) as error:
            facts[name] = {"partial": True, "error": {"line": None, "message": str(error)}, "comments": [], "imports": [], "assignments": [], "tests": []}
            if gate:
                facts[name]["gate"] = {"code": text, "bare": text, **EMPTY_GATE}
    sys.stdout.buffer.write(json.dumps(facts, ensure_ascii=True).encode("ascii"))


if __name__ == "__main__":
    main()
