"""The sign-in as the tests do it, against a tiny local app (a sign-in form, a home page, a "who am I" request): the
map's form steps sign the account in once, the session is saved and reused across processes while the app accepts
it, the API gets the session's cookie, and a refused password is never typed again. Skipped when this Playwright's
Chromium is not installed."""

import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

import pytest

from src.setup.auth import browser_session as sessions
from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import Account
from src.setup.auth.browser_session import browser_session, forget_session, own_session
from src.setup.auth.form_login import login_form_shown
from src.setup.auth.state import STATE_DIR
from src.setup.runtime import LaunchOnDemand, playwright

FORM = """<!doctype html><title>Shop</title><h1>Sign in</h1>{alert}
<form method="post" action="/sign-in"><label>Email <input name="email"></label>
<label>Password <input type="password" name="password"></label><button>Sign in</button></form>"""
AUTH = """```auth
platform: shop
ui: form
api: session-cookies
start: ${SHOP_URL}/sign-in
step: fill "Email" with login
step: fill password with password
step: click "Sign in"
signed in when: url starts with ${SHOP_URL}/home
login: ${SHOP_LOGIN}
password: ${SHOP_PASSWORD}
session check: ${SHOP_URL}/api/me
```"""


class App(BaseHTTPRequestHandler):
    sign_ins: list[str] = []

    def log_message(self, *_args: object) -> None:
        return None

    def _send(self, status: int, body: str = "", headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for name, value in {"Content-Type": "text/html", **(headers or {})}.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body.encode())

    def _signed_in(self) -> bool:
        return "session=s-1" in (self.headers.get("Cookie") or "")

    def do_GET(self) -> None:
        if self.path == "/sign-in":
            self._send(200, FORM.format(alert=""))
        elif self.path == "/home":
            self._send(200, "<h1>Welcome</h1>") if self._signed_in() else self._send(302, headers={"Location": "/sign-in"})
        elif self.path == "/api/me":
            self._send(200 if self._signed_in() else 401, '{"me": 1}', {"Content-Type": "application/json"})
        else:
            self._send(404)

    def do_POST(self) -> None:
        form = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
        App.sign_ins.append(form["password"][0])
        if form == {"email": ["user@shop.test"], "password": ["right-pass"]}:
            self._send(302, headers={"Location": "/home", "Set-Cookie": "session=s-1; Path=/"})
        else:
            self._send(200, FORM.format(alert='<p role="alert">Wrong email or password</p>'))


@pytest.fixture
def app(home_map) -> Iterator[str]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), App)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_address[1]}"
    home_map(AUTH, SHOP_URL=address, SHOP_LOGIN="user@shop.test", SHOP_PASSWORD="right-pass")
    App.sign_ins.clear()
    for file in STATE_DIR.glob("shop.*"):
        file.unlink()
    yield address
    server.shutdown()
    sessions._sessions.clear()


def test_the_account_signs_in_once_and_its_saved_session_is_reused_while_the_app_accepts_it(app):
    account = Account("shop", "user")
    with playwright() as pw:
        launch = LaunchOnDemand(pw)
        try:
            try:
                launch()
            except Exception as error:  # noqa: BLE001
                pytest.skip(f"no Chromium for this Playwright: {str(error).splitlines()[0]}")
            state = browser_session(launch, account)
            assert any(cookie["name"] == "session" for cookie in state["cookies"]), "the session's cookie"
            sessions._sessions.clear()  # another worker, another run: only the file on disk
            browser_session(launch, account)
            assert api_headers(launch, account) == {"Cookie": "session=s-1"}
            assert App.sign_ins == ["right-pass"], "signed in once; the saved session was checked and reused"

            page = launch().new_page()
            page.goto(f"{app}/sign-in")
            assert login_form_shown(page, "shop")
            page.close()

            own_session(launch(), account)
            assert len(App.sign_ins) == 2, "a session of its own is a fresh sign-in"
        finally:
            launch.close()


def test_a_refused_password_is_typed_once_and_never_again(app, home_map, monkeypatch):
    # A refused password waits out the whole signed-in wait (20 s) before it reads the page: 3 s here, so the test
    # stays well inside its 30 s limit on a busy machine — the refusal's words are what it checks, not the wait.
    monkeypatch.setattr("src.setup.auth.form_login.SIGNED_IN_TIMEOUT_S", 3)
    home_map(AUTH, SHOP_URL=app, SHOP_LOGIN="user@shop.test", SHOP_PASSWORD="wrong-pass")
    account = Account("shop", "user")
    with playwright() as pw:
        launch = LaunchOnDemand(pw)
        try:
            try:
                launch()
            except Exception as error:  # noqa: BLE001
                pytest.skip(f"no Chromium for this Playwright: {str(error).splitlines()[0]}")
            with pytest.raises(RuntimeError, match=r'The test account did not get signed in — .* showing "Wrong email or password"'):
                browser_session(launch, account)
            forget_session(account)
            with pytest.raises(RuntimeError, match="not tried again with the same login and password"):
                browser_session(launch, account)
            assert App.sign_ins == ["wrong-pass"], "the wrong password was typed once"
        finally:
            launch.close()
