"""The Python pack's source reader: facts about test files, read with ast and tokenize, never judged here.

Called once per command from Node (scripts/pack/python/reader.mjs) with every file at once:
stdin  {"files": {"<file>": "<text>"}}  (texts with \\n line ends)
stdout {"<file>": <facts>}              (ASCII JSON; lines 1-based, as ast gives them)

Facts of a file: its imports, its module-level assignments, its comments, and every test function (a function
decorated with @test / @test.skip / @test.fixme, or named test… as pytest collects it) with its decorators, the
classes around it (outermost first), its steps (`with step("…"):`) and its checks (`expect(…)` / `poll(…)` chains, `expect_screenshot(…)`,
`assert`, `answer_to(…)`, `answers_to(…)`, `answer_to_on(p)(…)`). A value is written as a literal when the source
spells it: {"value": …} for a text or a number, {"items": […]} for a list, {"call": name, "args", "kwargs"} for a
call; anything built in code is {"dynamic": true}. Each keeps "written", the source as written. An f-string keeps
its text with each placeholder as ${…} and is dynamic.

A file that does not parse is read again with its broken lines put out of the way (each becomes `pass`), so the
rest of it still lists; when even that fails, a line reader finds the tests by their decorators and indentation.
Either way the file's facts say "partial" and the first error.
"""
import ast
import io
import json
import re
import sys
import tokenize

CHECKS = {"expect", "expect_screenshot", "poll", "answer_to", "answers_to"}
TEST_DECORATOR = re.compile(r"^test(?:\.(skip|fixme))?$")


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
                if node.name.startswith("test") or any(TEST_DECORATOR.match(name) for name in names):
                    found.append(self.test(node, scopes))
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
            if match.group(1).startswith("test") or any(TEST_DECORATOR.match(name) for name in names):
                end = index
                for later in range(index + 1, len(lines)):
                    if lines[later].strip() and not lines[later].lstrip().startswith("#"):
                        if indent_of(lines[later]) <= indent_of(line):
                            break
                        end = later
                first = pending[0] if pending else index
                tests.append({"name": match.group(1), "line": first + 1, "column": indent_of(line) + 1, "endLine": end + 1, "defLine": index + 1, "decorators": decorators, "scopes": [], "steps": [], "checks": []})
        if stripped and not stripped.startswith("#"):
            pending = []
    return {"imports": [], "assignments": [], "tests": tests}


def facts_of(text):
    text = text.lstrip("﻿")
    comments = comments_of(text)
    try:
        tree = ast.parse(text)
        return {"partial": False, "error": None, "comments": comments, **Reader(text).read(tree)}
    except SyntaxError as error:
        problem = {"line": error.lineno, "message": error.msg}
    fixed = repaired(text)
    if fixed:
        tree, source = fixed
        return {"partial": True, "error": problem, "comments": comments, **Reader(source).read(tree)}
    return {"partial": True, "error": problem, "comments": comments, **scanned(text)}


def main():
    given = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    facts = {}
    for name, text in given.get("files", {}).items():
        try:
            facts[name] = facts_of(text)
        except (RecursionError, ValueError, MemoryError) as error:
            facts[name] = {"partial": True, "error": {"line": None, "message": str(error)}, "comments": [], "imports": [], "assignments": [], "tests": []}
    sys.stdout.buffer.write(json.dumps(facts, ensure_ascii=True).encode("ascii"))


if __name__ == "__main__":
    main()
