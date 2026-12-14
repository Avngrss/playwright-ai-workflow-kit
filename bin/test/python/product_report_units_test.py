"""The report's reading of the product and its tree: a 404/405 read against the app's contract (moved, still listed,
gone), a text the page shows reworded, the tree and Severity from the plans, a case's TMS link from the map, and the
Allure result as the report shows it (allure_post.py) — the TypeScript pack's product-change.ts, report-tree.ts,
tms.ts and readable-allure.reporter.ts."""

import json
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from src.reporting import product_change, report_tree
from src.reporting.allure_post import ReadableFirst, rewrite_results
from src.reporting.product_change import contract_finding, error_context, open_dialog, plan_of, reworded_in_product, screen_finding
from src.reporting.report_tree import report_labels
from src.reporting.tms import CaseLink, url_of
from src.setup import platforms
from src.setup.map_block import ROOT

CONTRACT = {"basePath": "/api", "paths": {"/orders/{id}": {}, "/orders/{id}/notes-history": {}, "/orders/profile": {}, "/carts": {}}}
MAP = """# Project map

## Apps and services

| Platform | Name | Kind | Env URL name | Docs | Notes |
|---|---|---|---|---|---|
| shop | shop-web | UI | `SHOP_URL` | — | |
| shop | shop-api | API | `SHOP_API_URL` | `{SHOP_API_URL}/swagger.json` | |

## Test cases (TMS)

- case link shop: https://tms.example/cases/{folder}/{id}
- case link: https://tms.example/case/{id}
"""


@pytest.fixture
def stand(monkeypatch: pytest.MonkeyPatch):
    """A tiny API whose contract is CONTRACT, the map naming it, its address in the environment."""

    class Contract(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 — http.server's name
            body = json.dumps(CONTRACT).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Contract)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    file = ROOT / "specs" / "project-map.md"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(MAP, encoding="utf-8")
    monkeypatch.setenv("SHOP_API_URL", f"http://127.0.0.1:{server.server_port}")
    platforms.env.cache_clear()
    product_change._contracts.clear()
    yield f"http://127.0.0.1:{server.server_port}/swagger.json"
    server.shutdown()
    file.unlink(missing_ok=True)
    platforms.env.cache_clear()


def test_a_404_reads_against_the_contract_moved_still_listed_or_gone(stand):
    moved = contract_finding("shop", "/api/orders/42/notes answered 404")
    assert moved == {"path": "/api/orders/42/notes", "docs": stand, "similar": "/api/orders/{id}/notes-history"}
    listed = contract_finding("shop", "The page's request /api/orders/42 answered 404")
    assert listed == {"path": "/api/orders/42", "docs": stand, "listed": "/api/orders/{id}"}
    spelled = contract_finding("shop", "/api/orders/profile answered 405")
    assert spelled and spelled["listed"] == "/api/orders/profile", "a path spelled out wins over a template"
    gone = contract_finding("shop", "/api/wishlists answered 404")
    assert gone == {"path": "/api/wishlists", "docs": stand}, "nothing like it: no similar path"
    assert contract_finding("shop", "/api/orders answered 500") is None, "only a 404 or 405 asks the contract"
    assert contract_finding("crm", "/api/orders/42/notes answered 404") is None, "an app the map gives no contract"


def test_a_text_reworded_on_the_page_is_a_screen_change_a_figure_never():
    assert screen_finding('Title\nExpected: "Orders in Progress"\nReceived: "Orders in progress"') == {"expected": "Orders in Progress", "shown": "Orders in progress"}
    assert screen_finding('Time\nExpected: "25 min"\nReceived: "17 min"') is None, "a figure that differs is a value"
    context = error_context('- heading "Orders in progress" [level=1]\n- button "Save changes"')
    found = screen_finding('Could not click the element within 10 s\nElement: get_by_role("button", name="Save chnages")', context)
    assert found == {"expected": "Save chnages", "shown": "Save changes"}, "a letter or two apart in a longer text"
    assert screen_finding('Could not click the element within 10 s\nElement: get_by_role("button", name="Pay")', context) is None
    assert error_context("  ") is None


def test_a_text_reworded_in_the_product_names_its_commit_and_a_dialog_open_at_the_failure(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from src.setup import app_wide

    product = tmp_path / "web-shop"
    (product / "src").mkdir(parents=True)

    def git(*args: str) -> str:
        return subprocess.run(["git", "-c", "user.email=kit@example.com", "-c", "user.name=kit", *args], cwd=product, capture_output=True, text=True, check=True).stdout

    git("init", "-q", "-b", "main")
    (product / "src" / "Title.tsx").write_text('export const title = "Orders in Progress";\n', encoding="utf-8")
    git("add", "-A")
    git("commit", "-q", "-m", "first")
    (product / "src" / "Title.tsx").write_text('export const title = "Orders in progress";\n', encoding="utf-8")
    git("commit", "-q", "-am", "SHOP-12 Rename the order states")
    sha = git("rev-parse", "--short", "HEAD").strip()
    monkeypatch.setattr(app_wide, "product_sources_of", lambda app: [app_wide.ProductSource("web-shop", str(product), "src", "main")])
    message = 'Page title\nExpected: "Orders in Progress"\nReceived: "Orders in progress"'
    assert reworded_in_product(message, "shop") == {"expected": "Orders in Progress", "shown": "Orders in progress", "commit": f"{sha} SHOP-12 Rename the order states"}
    assert reworded_in_product('Page title\nExpected: "Orders in progress"\nReceived: "Orders in Progress"', "shop") is None
    assert reworded_in_product('Page title\nExpected: "Orders in Progress"\nReceived: "Orders shipped"', "shop") is None
    assert reworded_in_product('Page title\nExpected: "Orders in Progess"\nReceived: "Orders in progress"', "shop") is None, "a text the product never had"
    monkeypatch.setattr(app_wide, "product_sources_of", lambda app: [])
    assert reworded_in_product(message, "shop") is None, "no product source: nothing"

    assert open_dialog(error_context('- main:\n  - heading "Wishlist" [level=1]\n  - dialog "Confirm removal":\n    - button "Remove"')) == "Confirm removal"
    assert open_dialog(error_context('- alertdialog:\n  - button "OK"')) == ""
    assert open_dialog(error_context('- main:\n  - heading "Wishlist" [level=1]')) is None
    assert open_dialog(None) is None


def _plan(path: str, text: str) -> None:
    file = ROOT / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(text, encoding="utf-8")


CART = """# Orders — Cart (shop)

### 1. TC-101 · S2 · Total includes delivery
- Value: Core · Severity: Critical · Priority: P1

### 2. A removed item leaves the total
- Value: Core · Severity: Major · Priority: P2

### 3. The cart keeps a note
- Value: Edge · Severity: Minor · Priority: P3
"""


@pytest.fixture
def plans():
    _plan("specs/shop/orders/cart/cart.md", CART)
    _plan("specs/e2e/shop/orders/order-paid.md", "# Order paid (shop)\n\n### 1. Customer pays an order\n- Severity: Major\n")
    yield
    for path in ("specs/shop", "specs/e2e"):
        for file in sorted((ROOT / path).rglob("*"), reverse=True):
            file.unlink() if file.is_file() else file.rmdir()
        (ROOT / path).rmdir()


def test_the_tree_and_the_severity_come_from_the_folders_and_the_plans(plans):
    spec = "tests/ui/shop/orders/cart/cart_ui_test.py"
    labels = report_labels(spec, ["@regression"], "shop", "TC-101 · S2 · Total includes delivery")
    assert labels == [
        {"name": "epic", "value": "Shop"},
        {"name": "feature", "value": "Orders"},
        {"name": "story", "value": "Cart"},
        {"name": "layer", "value": "UI"},
        {"name": "severity", "value": "critical"},
        {"name": "platform", "value": "shop"},
        {"name": "tag", "value": "shop"},
    ]
    assert report_tree.severity_of(spec, "A removed item leaves the total", []) == "normal", "Major is Allure's normal"
    assert report_tree.severity_of(spec, "The cart keeps a note", []) == "minor"
    assert report_tree.severity_of(spec, "Not in the plan", ["@smoke"]) == "critical", "no scenario: the tag decides"
    journey = "tests/e2e/shop/orders/order_paid_e2e_test.py"
    assert report_tree.severity_from_plan(journey, "Customer pays an order") == "normal", "a journey's own plan"
    assert report_tree.grouping_of(journey, "shop") == {"epic": "Shop", "feature": "User journeys (E2E)", "story": "Orders"}
    assert report_tree.grouping_of("tests/smoke/sign_in_smoke_test.py", "crm") == {"epic": "CRM", "feature": "Smoke · is the stand alive", "story": "Sign-in"}
    assert report_tree.grouping_of("tests/smoke/stand_smoke_test.py", "crm") == {"epic": "CRM", "feature": "Smoke · is the stand alive", "story": "Stand"}
    assert report_tree.grouping_of(spec, "shop", ["@smoke"], smoke_run=True)["feature"] == "Smoke · is the stand alive"
    assert plan_of(spec, ROOT) == "specs/shop/orders/cart/cart.md" and plan_of(journey, ROOT) == "specs/e2e/shop/orders/order-paid.md"
    assert plan_of("tests/ui/shop/orders/wishlist/wishlist_ui_test.py", ROOT) is None, "no plan, none named"


def test_a_case_link_is_built_from_the_map(stand):
    assert url_of("shop", CaseLink(written="TC-101", folder="12")) == "https://tms.example/cases/12/101"
    assert url_of("shop", CaseLink(written="101")) is None, "the app's link needs a folder the spec does not give"
    assert url_of("crm", CaseLink(written="C7")) == "https://tms.example/case/7", "the link with no app is the fallback"
    assert url_of("shop", CaseLink(written="https://x.example/9", url="https://x.example/9")) == "https://x.example/9"


def test_an_allure_result_reads_as_the_typescript_report(tmp_path: Path):
    node = "tests/ui/shop/orders/cart/cart_ui_test.py::TestCart::test_total[ui:shop]"
    result = {
        "uuid": "r1",
        "name": "TC-101 · S2 · Total includes delivery",
        "status": "broken",
        "statusDetails": {"message": "AssertionError: Total shown", "trace": "long pytest trace"},
        "steps": [{"name": "Pay and verify the total", "status": "broken", "statusDetails": {"message": "AssertionError: Total shown\nassert 12 == 13", "trace": "x"}}],
        "parameters": [{"name": "aqa_project", "value": "'ui:shop'"}],
        "labels": [{"name": n, "value": v} for n, v in (("tag", "@regression"), ("tag", "regression"), ("parentSuite", "tests.ui"), ("suite", "cart_ui_test"), ("host", "pc"), ("thread", "1"), ("framework", "pytest"), ("language", "cpython3"), ("package", "tests.ui"), ("aqa-node", node))],
    }
    (tmp_path / "r1-result.json").write_text(json.dumps(result), encoding="utf-8")
    container = {"uuid": "c1", "children": ["r1"], "befores": [{"name": "page", "status": "passed", "steps": [{"name": "Setup: open the cart", "status": "passed"}]}], "afters": [{"name": "page::fin", "status": "passed", "attachments": [{"name": "Background errors", "source": "a.txt"}]}]}
    (tmp_path / "c1-container.json").write_text(json.dumps(container), encoding="utf-8")
    shown = {
        node: {
            "title": "TC-101 · S2 · Total includes delivery",
            "project": "ui:shop",
            "allure": {"labels": [{"name": "epic", "value": "Shop"}, {"name": "severity", "value": "critical"}, {"name": "platform", "value": "shop"}, {"name": "tag", "value": "shop"}], "tags": ["regression"], "describes": ["Cart"], "links": ["https://tms.example/case/101"]},
            "status": "failed",
            "cause": "check did not match",
            "message": "No change found where it failed — a bug, or the stand's data or deploy\nCause: check did not match\n\nTotal shown",
            "links": [{"url": "https://tracker.example/browse/SHOP-12", "name": "SHOP-12 — merged nearby"}],
            "trace": "at tests/ui/shop/orders/cart/cart_ui_test.py:12  assert 12 == 13",
        }
    }
    product = {"apps": {"shop": {"since": "2026-11-28", "sinceGreen": True, "sources": [{"name": "web-shop", "ref": "origin/main", "sha": "a1b2c3d"}], "keyed": [{"key": "SHOP-12", "paths": ["src/cart/Total.tsx"]}], "unkeyed": []}}}
    assert rewrite_results(tmp_path, shown, product) == 1
    assert (tmp_path / "environment.properties").read_text(encoding="utf-8") == "Product=main a1b2c3d\nMerged\\ since=2026-11-28 (green) · 1 tickets\nSHOP-12=cart\n"
    written = json.loads((tmp_path / "r1-result.json").read_text(encoding="utf-8"))
    labels = [(each["name"], each["value"]) for each in written["labels"]]
    assert labels == [("tag", "regression"), ("parentSuite", "ui:shop"), ("subSuite", "Cart"), ("epic", "Shop"), ("severity", "critical"), ("platform", "shop"), ("tag", "shop"), ("cause", "check did not match")]
    assert written["parameters"] == [{"name": "Project", "value": "ui:shop"}], "the internal parameter is hidden"
    assert written["status"] == "failed" and written["statusDetails"]["message"].startswith("No change found where it failed — a bug, or the stand's data or deploy\nCause: ")
    assert written["links"] == [{"type": "tms", "url": "https://tms.example/case/101"}, {"url": "https://tracker.example/browse/SHOP-12", "name": "SHOP-12 — merged nearby", "type": "issue"}]
    assert [step["name"] for step in written["steps"]] == ["Setup: open the cart", "Pay and verify the total"]
    assert written["steps"][1] == {"name": "Pay and verify the total", "status": "failed", "statusDetails": {"message": "Total shown"}}
    assert written["attachments"] == [{"name": "Background errors", "source": "a.txt"}]
    assert not (tmp_path / "c1-container.json").exists(), "no fixture sections in the report"
    assert rewrite_results(tmp_path, shown) == 0, "a result already rewritten is left alone"


def test_the_terminal_shows_the_readable_line_above_the_traceback():
    lines: list[str] = []

    class Out:
        def line(self, text: str = "", **_: object) -> None:
            lines.append(text)

    first = ReadableFirst("Not explained by the run — the agent decides · check did not match: Total shown", "Traceback text")
    first.toterminal(Out())
    assert lines == ["Not explained by the run — the agent decides · check did not match: Total shown", "", "Traceback text"]
    assert str(first).startswith("Not explained by the run")
