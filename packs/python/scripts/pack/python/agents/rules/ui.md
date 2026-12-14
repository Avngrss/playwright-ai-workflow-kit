---
description: Page Objects and components — one route per Page Object, locators, actions and readers only, no state, opening a page, pages built alike share a base, when a block becomes a component (three reasons), locator priority and shape, who checks what in UI tests, messages after actions, visual masks, ownership decisions, refactoring on request
globs: src/pages/**, src/components/**, tests/ui/**, tests/e2e/**
alwaysApply: false
---

# Page Objects and components

## Ownership

- A **Page Object** owns one page, screen, route or navigation boundary: route beats visual placement — an
  area with its own URL or menu entry gets its own Page Object (`src/pages/<app>/<name>_page.py`); a block
  that is part of an existing page's layout never gets one.
- A **component** owns one meaningful block inside a page (§When a component). Page Objects compose
  components; tests reach a component through its page (`orders_page.filters.choose("Open")`).
- Wired in `src/fixtures/<app>/pages.py`; specs take Page Objects from fixtures, never `XPage(page)`
  (`qa:gate`, UI specs) — E2E may, on a second role's own browser context.
- Neither orchestrates a flow across pages, knows unrelated pages or a whole journey, nor becomes a domain
  service: cross-page flows are the spec's, each page through its own Page Object.

## What it holds — and nothing else

**Locators** (set once in `__init__`, §Locators), **the components it is made of**, **actions** a person takes,
**readers** of what the screen shows, as shown, and structural markers. Both answer in the case's words:
- an action of the case is **one method** — `orders.expand(order)` finds the row and expands it; the test
  does not chain `search`, `row` and `expand`;
- a block a test checks has **one reader**, `read()`, returning the block as one object or list shaped like
  its expectation `shown_<block>(…)` (`specs.md` §A UI test reads as its case). Which of two toggles is on is
  a reader too (`selected_view()` → "Completed"); data components return what is shown
  (`results.names()`, `results.prices()`).

An action ends when the screen is ready for the next one: the content or its empty state is shown, a spinner
is gone. The address is not that sign: on a client-side route (`#/active`, a router push) it changes before the
screen does — wait for what the screen shows (the tab shown selected, the new heading), never `wait_for_url` before
a read (the gate warns).

| Not a Page Object's job | Its home |
|---|---|
| `expect`, `assert`, `with step(…)`, fixtures, screenshots, test-runner logic, reporting metadata | the spec |
| test data (builders, generators, defaults, random values), API setup, `os.environ` | `src/data/`, fixtures |
| cross-page flows, another route's locators | the spec, each page through its own Page Object |
| listening to the network (`expect_response`, `on("request")`, `capture_requests`) | the spec: the action's answer through `answer_to` / `answers_to`, the Page Object method handed to it; sent requests through `capture_requests`; answer paths with their method and schema in the app's client (`answer_path("POST", …)`), other request patterns in `src/setup/<app>/` |
| mocking a response (`page.route`) | the spec, under `# mocked:` |
| preparing the browser (`add_init_script`, storage, cookies, `page.evaluate`) | `src/setup/<app>/`; an `open…()` may call it |
| turning shown text into data or back (dates, money) | the app's display helper `src/assertions/<app>/display.py` |
| any module-level function or value besides the class and the types its methods take | the home of what it is |

- **The one network wait allowed**: when the screen gives no sign that new data arrived (figures change in
  place), the action waits for the answers that bring it — `when_answered(self.page, paths, lambda: …)`, never a
  hand-written `expect_response`, and only for an action that surely asks the server. It waits up to 20 s
  (`ANSWER_TIMEOUT_MS`, apart from a click's limit); a later answer fails as "No answer within 20 s to …" (the
  stand), and every answer over 5 s is listed under the run summary ("Slow answers") — never a test's own timeout
  for it. **Never for an answer
  the case takes as truth**: the spec takes that one through `answer_to` (`specs.md` §A UI test reads as its
  case) — the method acts, may wait for its own screen, and never returns or checks that answer.
- **No state**: every field set once, in `__init__`; no stored answer, counter or flag.
- `self.page` is the Page Object's own: a spec never reaches past the Page Object (`orders_page.page.get_by_role(…)`); a spec that needs the browser
  itself takes the `page` fixture.
- **Method design**: explicit, user intent, only what current tests use — no
  `perform_advanced_sorting_workflow_with_validation()`, no `sort_by_rating()` "for later", never an action and a
  check in one method (`sort_by_price_desc_and_verify()`).

## Opening a page

- Addresses are relative to the app's own, never from the host's root: `goto("./")`, `goto("orders/42")` — an app
  under a path (`https://host/shop`) keeps it; `goto("/orders")` would open the host's root (the gate fails it).
- After navigating, `app_ready(self.page)` (`src/setup/app_wide.py`) — the app's "loaded" sign from the map's
  ```app-wide block (`ready when: hidden …`). Overlays the app shows on its own (a cookie banner, "what's new",
  "session expired") are closed there, on every page: add a `dismiss:` line to the map, never handle them in a
  spec or Page Object (`add_locator_handler` elsewhere fails the gate). A toast is never such an overlay — it is
  the app's answer to an action and the test checks it.
- `open()` waits for "content **or** empty state", never one only. A loaded or empty-state marker holds for
  every viewer and data state: check it live for each role the plan uses and both data states; match every
  variant (`get_by_text(re.compile(r"(You have|This customer has) no orders yet"))`), naming them in a comment. A
  regex handed to Playwright runs in the browser: JavaScript syntax only — no `(?P<name>…)`, `\A`, `\Z` (refused).
- A move that opens a new tab (`target="_blank"`) returns the new tab's Page Object and the test continues
  there; not under test → open the target's address in its own tab instead:

  ```python
  def open_customer_profile(self) -> ProfilePage:
      with self.page.expect_popup() as popup:
          self.customer_link.click()
      app_ready(popup.value)
      return ProfilePage(popup.value)
  ```

- Never another route's locators: after navigating from A to B, B's markers come from B's Page Object.

## Pages built alike share a base

Pages of one kind (reports with one period picker, settings tabs) differ in what they show, not how they open.
Their base opens them, goes through the menu and works the shared controls; each page **declares** what
differs and copies no method:

```python
class ReportPage(AppPage):
    address: ClassVar[str]
    menu_item: ClassVar[str]
    loads_from: ClassVar[list[str]]

    def open(self) -> None:
        when_answered(self.page, self.loads_from, lambda: self.page.goto(self.address))
        app_ready(self.page)


class SalesReportPage(ReportPage):
    address = "reports/sales"
    menu_item = "Sales"
    loads_from = ["/api/reports/sales"]
```

The base reads declarations only in its methods, never its `__init__`. What a page still draws after its data
arrives goes in one `ready()` hook the base calls. A page that opens differently overrides that one method and
says why. A public method written again in two siblings is the base's.

## When a component

A block becomes a component for one of **three reasons** — by meaning, not by count:
1. **It appears on 2+ pages or routes** (a header and its search, a side menu, a shared dialog or picker):
   one copy in `src/components/<app>/`.
2. **It repeats on its page**, each copy with parts of its own (a card per item, a row with its buttons): one
   component per copy — `orders_page.card(name).edit_button`.
3. **It is a self-contained block with behaviour of its own** (its own root, actions or readers: a dialog, a
   table you search and read, a widget you work) and keeping it would push the Page Object past **~15
   locators or ~150 statements**.

- Never size alone (it is the sign to look for such a block — the gate warns past it), never a root locator
  alone, never because a block exists visually. A group of plain fields with no actions of its own stays in its
  owner under a comment naming the group; a block used only inside one other component stays part of it; a
  wrapper renaming a Playwright call never qualifies; no component per field.
- **Look before creating**: search `src/components/<app>/` and Page Objects holding such a block; extend what
  exists. **One component per kind**: blocks differing only in an optional part are one component whose
  readers cover both.
- **It lives inside its root**: it takes its root (or the container and title that find it), every locator
  starts from the root, and what the library draws outside it (a picker's list, a tooltip) is reached through
  `self.root.page`. It keeps no state.
- **App-wide parts** (header, side menu) are reached alike from every Page Object — a shared base Page Object or
  a `layout` field every page gets — never re-created per page. A sign-out through them needs a session of its
  own (`specs.md` §Signing in).
- **Several apps on one design system**: a design-system component lives once in a library-named folder
  (`src/components/design_system/`) and every app's Page Objects use it. Page Objects, clients and builders
  always stay under their app.
- **The plan names them** before code: the UI brief's `Components: reuse <Name> · new <Name> (reason 1 | 2 | 3)`.

## Locators

`get_by_test_id` when the element has one → `get_by_role` with its accessible name → `get_by_label` →
`get_by_placeholder` → `get_by_text` (when stable, and always inside a block — `self.root.get_by_text(…)`, a row,
a dialog — never the whole page) → CSS as a last resort.
- The test id attribute is the app's own: the ```app-wide `test id:` line in the map (`data-testid` without one);
  check it live. `get_by_test_id` reads it — never hand-roll `locator('[data-testid="…"]')`. No test id → never
  invent one; take the next option, and when it is fragile note the missing test id in the plan's change log.
- No `nth-child`, generated class names or layout-dependent selectors without a stated reason. XPath only for an
  element found by its place next to one located the usual way (`row.locator("xpath=following-sibling::tr[1]")`).
  Locators come from the live app (`live-app.md`) — never guessed — and live only in Page Objects and components.
- Every locator and component is a field set once in `__init__`, one line each
  (`self.email = page.get_by_test_id("email")`, `self.banner = Banner(page.get_by_role("banner"))`). A locator
  others start from (the main area) is a field set above them (`self.main`). A subclass calls
  `super().__init__(page)` first. One name per locator: no field set from another (`self.months = self.axis_labels`).
- **The one parameterized locator**: a method taking a parameter only when the element has no role, label,
  placeholder or test id and only spec-supplied data finds it — exactly that one locator, no action or check.

## Who checks what

- Page Objects and components return what the screen shows; the spec decides what it means, comparing a reader
  with an expectation from `src/assertions/<app>/`:
  `assert order.delivery.read() == shown_delivery(placed_order), "Delivery details"`.
- A rule the shown figures follow (each row adds up) is one named rule in `src/assertions/<app>/` that returns
  what breaks it, and the step checks it: `assert rows_not_adding_up(totals.figures()) == [], "Rows whose parts do
  not add up"` (`code.md` §Checks in the step). A rule never sends a request, calls a Page Object, changes data
  or hides a step.
- After a navigation the destination is checked through its own Page Object, never the page it came from.
- **What the app says after an action** (a toast, snackbar or alert after a save, delete or send — the plan's
  `expect` and UI brief `Messages:`): `expect(toast_with(page, "<exact text>"), 'Message "<exact text>"').to_be_visible()`
  (`src/assertions/shared/toast.py`) on the next line after the action — it closes itself within seconds — and
  then what the action left (the row, the changed value); the message alone never passes the case. Never close
  it, wait it out or check that it disappears; a failed UI test's report quotes every message the app showed.
- **Visual masks**: a Page Object exposes `self.visual_mask_targets = [self.email_input, self.phone_input]` for the
  plan-backed fields only; the spec passes them as `mask=`; a reusable mask helper lives in
  `src/assertions/<app>/` (`specs.md` §Visual checkpoints).

## Ownership decisions and refactoring

- **A refactor only on request**: the gate warning about a Page Object's size, siblings repeating their base or a
  repeat is fixed by a behaviour-preserving refactor the user asks for — test names, steps, checks, tags and
  fixture contracts unchanged; a component split only for one of the three reasons of §When a component. Then
  one `npm run verify` of the impacted specs.
- Unclear owner → decide per candidate: **keep** · **extract** a component now (one of the three reasons) ·
  **reuse** an existing component · **postpone** · **remove** an unnecessary abstraction.
- Verify: `npm run verify -- <app> <the impacted spec>`, with `--also <the other specs>` when the component is
  shared.

## Before accepting UI code

None of: a scenario check in a Page Object or component; a speculative or unused member; an undocumented fragile
locator; a changing field; network capture, browser preparation or value conversion in a Page Object; a Page
Object returning the answer the case takes as truth; a page copying its base's `open()`; two components for one
kind of block; a block read in pieces the test joins; an action of the case split into calls the test chains.
