<!-- The Python pack's part of agents/rules/live-app.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:writing-a-new-page-object -->
## Writing a new Page Object

0. **The screen map first** (§The screen map): its elements for this screen go straight into the Page Object;
   the steps below only for what it lacks.
1. Navigate to the real URL from the map / `.env`, never an invented one.
2. Snapshot — the interactive elements with their real accessible names.
3. Walk the path the test will take — its clicks, no shortcut by address (a new tab, a redirect, a dialog on
   the way). A click that seemed to do nothing → list the tabs. A switch of context (workspace, account,
   language) is made from the page the test switches on; record where it lands (UI brief `Lands:`).
4. After an action that saves, deletes, sends — or fails — capture what the app says, right after the action
   (a toast closes within seconds), through the MCP's evaluate:
   `() => [...document.querySelectorAll('[role=alert], [role=status]')].map((e) => e.textContent.trim()).filter(Boolean)`;
   none yet → once more. Write the exact texts into the UI brief (`Messages: <action> → success "<text>" ·
   error "<text>"`), the error from a case that makes it fail.
5. Check the element's test id first (`(el) => el.getAttribute('<attribute>')` on its ref — the app's
   ```app-wide `test id:` line in the map, `data-testid` without one; the app marks its elements with another
   attribute → that line is missing or wrong: fix the map): a value → `get_by_test_id("<value>")`; none → the locator the MCP's action code
   shows, in Python's snake_case (`getByRole` → `get_by_role`). Never second-guess it into CSS (`ui.md` §Locators).
6. Use the network requests list for the `Route:` evidence (`plans.md` §Routes): whether the move goes to the
   server, its method, path and query, what it sent and what the answer holds (the script prints a body the
   list does not show; never a request's headers — they carry the token) — twice where the app caches; and
   the real method and path of a request a mock must match.
7. Close the browser when done.

<!-- pack:saved-session-script -->
- **The saved-session script** — a check of what the plan already names (a text, a count, a request's answer),
  a locator heal, and whenever the MCP gives no answer within a minute (close it; never a second browser over a
  hung one): a one-off `scripts/scratch-<what>.py` (outside `tests/`, deleted after — `01-workflow.md`
  §Cleanup), run from the test home with `.venv`'s Python (`.venv/Scripts/python` on Windows, `.venv/bin/python`
  elsewhere), printing only what the check needs. It opens the page as the test does, with the role's session as
  `storage_state`, and walks the case's own gesture:

  ```python
  from playwright.sync_api import sync_playwright

  from src.setup.platforms import url_of  # the app's address from .env, as the tests read it

  with sync_playwright() as playwright:
      playwright.selectors.set_test_id_attribute("data-test")  # the app's `test id:` line (the map's app-wide block); none → leave out
      browser = playwright.chromium.launch()
      context = browser.new_context(
          storage_state="state/shop.customer.<host>.session.json",
          timezone_id="UTC", locale="en-US",  # the app's `timezone:` / `locale:` lines, as the tests run
      )
      page = context.new_page()
      with page.expect_response(lambda response: "api/orders" in response.url) as answer:
          page.goto(url_of("shop", "ui").rstrip("/") + "/orders")
      print(answer.value.status, page.get_by_role("row").count())
      browser.close()
  ```

- **No Playwright MCP in this agent** → the saved-session script explores too (signed out: no `storage_state`):
  `page.locator("body").aria_snapshot()` for the snapshot, `page.on("request", …)` for the network list,
  `page.evaluate(…)` for the probes this rule runs through the MCP's evaluate.
