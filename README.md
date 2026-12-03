# TodoMVC demo in Python — Playwright AI Workflow Kit

> **This branch is a demo, not the kit.** The kit, its install and its documentation live on
> [`main`](https://github.com/Avngrss/playwright-ai-workflow-kit). Here is the kit installed with
> `--language python` plus what one pass of its agent left behind on a real app — and nothing else. The same pass
> in TypeScript: the [`demo/todomvc`](https://github.com/Avngrss/playwright-ai-workflow-kit/tree/demo/todomvc) branch.

The app is [TodoMVC](https://demo.playwright.dev/todomvc): public, no account, no API — the list lives in the
browser. The plan, the case titles and tags are the TypeScript demo's; the tests are pytest.

## Run it

Node 22+ and Python 3.11+.

```bash
git clone -b demo/todomvc-python https://github.com/Avngrss/playwright-ai-workflow-kit.git todomvc-python-demo
cd todomvc-python-demo && npm install && npm run env:prepare   # npm install builds .venv; .env gets the TodoMVC address
npm run test:app -- todomvc                                    # 6 passed: the "web app opens" smoke + 5 UI tests
npm run allure:report && npm run allure:open
```

## What the agent wrote

| File | What it is |
|---|---|
| [`specs/project-map.md`](specs/project-map.md) | the app's row (`todomvc`, `UI_BASE_URL`) and its sign-in block: `ui: none`, `api: none` — a public app |
| [`.env.example`](.env.example) | `UI_BASE_URL=https://demo.playwright.dev/todomvc` |
| [`specs/todomvc/todos/todo-list/todo-list.md`](specs/todomvc/todos/todo-list/todo-list.md) | the plan: 5 cases to write, 2 *Not now* |
| [`tests/ui/todomvc/todos/todo-list/todo_list_ui_test.py`](tests/ui/todomvc/todos/todo-list/todo_list_ui_test.py) | the 5 tests, one per case, steps worded as the case |
| [`src/pages/todomvc/todo_list_page.py`](src/pages/todomvc/todo_list_page.py) | the Page Object: actions and one `read()` of the list — no checks inside |
| [`src/assertions/todomvc/todo_list.py`](src/assertions/todomvc/todo_list.py) | `shown_todo_list()` — the expected list built from the case's data |
| [`src/fixtures/todomvc/`](src/fixtures/todomvc/), [`tests/ui/todomvc/conftest.py`](tests/ui/todomvc/conftest.py) | the app's fixtures: the page, and `list_with_one_done` — the list two cases start from |

Before it was called done, `npm run verify -- todomvc <spec>` spoiled each expected value once (the test had to go
red at that line), then ran the tests in one pass without a retry.
