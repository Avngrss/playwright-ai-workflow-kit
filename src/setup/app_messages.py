"""Messages the app announces — toasts, snackbars, alerts (role "alert" or "status") — recorded as they appear, in
every tab of the test. A toast closes itself after a few seconds, so by the time a failed check gives up it is often
gone: the failure quotes what the app said meanwhile ("Name already exists") instead of only "not found". Part of the
page layer (src/fixtures/pages.py); a test checks a message in its step with
`expect(toast_with(page, text), …).to_be_visible()`.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from playwright.sync_api import BrowserContext

BINDING = "__aqaAppMessage"
KEPT = 20
SCRIPT = """(binding) => {
  const SELECTOR = "[role=alert], [role=status]";
  const said = new WeakMap();
  // The text is read a moment later: a toast often gets its text right after it is added.
  const report = (element) => setTimeout(() => {
    const text = (element.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 200);
    if (!text || said.get(element) === text) return;
    said.set(element, text);
    window[binding]?.(text);
  }, 100);
  new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (node.matches(SELECTOR)) report(node);
        node.querySelectorAll(SELECTOR).forEach(report);
      });
      const changed = record.target instanceof Element ? record.target : record.target.parentElement;
      const host = changed?.closest(SELECTOR);
      if (host) report(host);
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });
}"""


def record_app_messages(context: BrowserContext) -> list[str]:
    """The messages the app shows in this context from now on — the last 20, a repeat in a row once."""
    messages: list[str] = []

    def said(_source: Any, text: str) -> None:
        if messages and messages[-1] == text:
            return
        messages.append(text)
        if len(messages) > KEPT:
            messages.pop(0)

    context.expose_binding(BINDING, said)
    context.add_init_script(f"({SCRIPT})({BINDING!r})")
    return messages
