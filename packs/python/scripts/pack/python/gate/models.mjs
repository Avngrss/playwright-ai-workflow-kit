import { core } from "../core.mjs";
import { gateOf } from "./facts.mjs";

const { inProgress } = await core("gate/context.mjs");

/**
 * Page Objects and components (agents/rules/ui.md): locators set once in `__init__` (or a property), actions and
 * readers of what is shown — nothing else. These rules look only at the files being written: committed code is not
 * reworked for a later rule. The TypeScript pack's rule (scripts/pack/ts/gate/models.mjs) on Python classes: a locator
 * is `self.x = page.get_by_…(…)` / `.locator(…)` / `.filter(…)` in `__init__` or a property returning one; a field
 * holding a component (`self.cart = Cart(page)`) is a block already moved out.
 */

/** The statements that do something — what sizes count (docstrings are not statements here). */
export const workingStatements = (file) => gateOf(file).statements.filter(({ kind }) => kind !== "decorator");

function checkModels(files, report) {
  const changed = inProgress("src");
  const writing = (file) => !changed || changed.has(file);
  const reads = new Set(files.testCode.flatMap((file) => gateOf(file).attrReads));
  const classes = files.uiModels.flatMap((file) => gateOf(file).classes.filter(({ model }) => !model).map((each) => ({ ...each, file })));

  for (const file of files.uiModels.filter(writing)) {
    const own = classes.filter((model) => model.file === file);
    if (!own.length) continue;

    // Past ~15 locators / ~150 statements it holds a block of its own.
    const locators = own.reduce((sum, model) => sum + model.init.filter(({ locator }) => locator).length + model.props.filter(({ component }) => !component).length, 0);
    const lines = workingStatements(file).length;
    if (locators > 15 || lines > 150) {
      const move = files.components.includes(file)
        ? "look for a part with actions of its own (a tab you work) to make its own component; plain fields stay"
        : "look for a self-contained block with actions of its own, or a block repeated per item, to make a component; plain fields stay";
      report.warn(file, `${locators} locators / ${lines} statements (guide ~15 / ~150) — ${move}`);
    }

    // It keeps no state: every field is set once, in __init__.
    const changing = [...new Set(own.flatMap(({ state }) => state.map(({ attr }) => attr)))];
    if (changing.length) report.warn(file, `${changing.join(", ")} — a field that changes keeps state; a Page Object holds locators, actions and readers (every field set once in __init__)`);

    // One name per locator.
    for (const { attr, alias } of own.flatMap(({ init, props }) => [...init, ...props.map(({ name, alias }) => ({ attr: name, alias }))]).filter(({ alias }) => alias)) {
      report.warn(file, `'${attr}' is a second name for '${alias}' — one name per locator`);
    }

    // Nothing kept that no test uses: read as `.name` (not only set) anywhere in the test code.
    const members = [...new Set(own.flatMap(({ init, state, props, methods }) => [...init.map(({ attr }) => attr), ...state.map(({ attr }) => attr), ...props.map(({ name }) => name), ...methods.map(({ name }) => name)]))];
    const unused = members.filter((name) => !/^__\w+__$/.test(name) && !reads.has(name));
    if (unused.length) report.fail(file, `${unused.join(", ")} used nowhere — delete until a test needs it`);
  }

  // Pages built alike share a base that acts; a public method written again in two of its subclasses is the base's.
  const siblings = new Map();
  for (const model of classes.filter(({ bases, file }) => bases.some((base) => base && base !== "object") && files.pages.includes(file))) {
    const base = model.bases.find((each) => each && each !== "object");
    for (const { name } of model.methods.filter(({ name }) => !name.startsWith("_"))) {
      const key = `${base}.${name}`;
      siblings.set(key, [...(siblings.get(key) ?? []), model]);
    }
  }
  for (const [key, models] of siblings) {
    if (models.length < 2 || !models.some(({ file }) => writing(file))) continue;
    const [base, method] = [key.slice(0, key.lastIndexOf(".")), key.slice(key.lastIndexOf(".") + 1)];
    report.warn(models.find(({ file }) => writing(file)).file, `${method}() is written in ${models.map(({ name }) => name).join(", ")}, all extending ${base} — pages built alike: the base does it, each page declares what differs (agents/rules/ui.md)`);
  }
}

export const modelRules = [checkModels];
