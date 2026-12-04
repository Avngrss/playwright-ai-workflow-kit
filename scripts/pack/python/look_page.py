"""A look at a page for `npm run probe` and `npm run screen:requests` (scripts/pack/contracts.md §A look at a page):
the .venv's Python Playwright, Chromium headless, with the role's saved session — read-only. The request comes as JSON
on stdin, the result goes as one JSON line to stdout; core words and masks it."""

import json
import sys
import time

CALLS = {"xhr", "fetch"}


def first_line(error: BaseException) -> str:
    return (str(error).splitlines() or [type(error).__name__])[0]


def look(request: dict) -> dict:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as error:
        return {"ok": False, "error": f"no playwright in .venv (npm install) — {first_line(error)}"}
    wait = request.get("wait")
    record = request.get("record")
    with sync_playwright() as playwright:
        browser = None
        try:
            browser = playwright.chromium.launch()
            context = browser.new_context(storage_state=request["session"], ignore_https_errors=True, viewport={"width": request.get("width") or 1280, "height": 720})
            page = context.new_page()
            waited, recorded, finished, failed = [], [], set(), {}
            page.on("response", lambda response: waited.append(response) if wait and response.request.resource_type in CALLS and wait in response.url else None)
            page.on("request", lambda call: recorded.append(call) if record and call.resource_type in CALLS and call.url.startswith(record) else None)
            page.on("requestfinished", lambda call: finished.add(id(call)))
            page.on("requestfailed", lambda call: failed.__setitem__(id(call), call.failure or "no answer"))
            main = page.goto(request["url"], wait_until="load", timeout=30_000)
            end = time.monotonic() + 30
            while wait and not waited and time.monotonic() < end:
                page.wait_for_timeout(100)
            try:
                page.wait_for_load_state("networkidle", timeout=10_000)
            except Exception:  # noqa: BLE001 — a page that never settles is read as it is
                pass

            result: dict = {"ok": True, "url": page.url, "status": main.status if main else None, "counts": [], "texts": [], "testIds": None, "requests": []}
            if wait:
                result["wait"] = {"method": waited[0].request.method, "url": waited[0].url, "status": waited[0].status} if waited else None
            for selector in request.get("count") or []:
                try:
                    result["counts"].append({"selector": selector, "count": page.locator(selector).count()})
                except Exception as error:  # noqa: BLE001 — not a locator: said, the rest still read
                    result["counts"].append({"selector": selector, "error": first_line(error)})
            for selector in request.get("texts") or []:
                try:
                    result["texts"].append({"selector": selector, "texts": page.locator(selector).all_inner_texts()})
                except Exception as error:  # noqa: BLE001
                    result["texts"].append({"selector": selector, "error": first_line(error)})
            attribute = request.get("testIdAttribute")
            if attribute:
                result["testIds"] = page.evaluate(
                    "(name) => [...document.querySelectorAll(`[${name}]`)].map((element) => ({ value: element.getAttribute(name), tag: element.tagName.toLowerCase() }))",
                    attribute,
                )
            for call in recorded:
                status: object = "pending"
                body = ""
                if id(call) in failed:
                    status = f"failed ({failed[id(call)]})"
                elif id(call) in finished:
                    response = call.response()
                    status = response.status if response else "no response"
                    try:
                        body = response.text() if response else ""
                    except Exception:  # noqa: BLE001
                        body = "(not readable)"
                result["requests"].append({"method": call.method, "url": call.url, "sent": call.post_data, "status": status, "body": body})
            return result
        except Exception as error:  # noqa: BLE001 — the page could not be opened: said as data
            return {"ok": False, "error": first_line(error)}
        finally:
            if browser:
                browser.close()


if __name__ == "__main__":
    print(json.dumps(look(json.loads(sys.stdin.read()))))
