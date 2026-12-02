"""The one auth interface tests and fixtures use, whatever way an app logs in:

    browser_session(browser, Account(platform, role)) → a signed-in browser session (storage_state) for UI tests
    own_session(browser, account) / sign_in_here(page, account) → a test's own session / its own sign-in step
    api_headers(launch, Account(platform, role))      → the headers API requests send

The way (a form, a token endpoint, a refresh token, the app's sign-in request, a key, or a project's own client in
./project.py) comes from the app's ```auth block in specs/project-map.md §Auth. Sessions and API headers are shared by
all workers and reused across runs (state/); one worker signs an account in while the others wait.
"""

from src.setup.auth.api_credentials import api_headers
from src.setup.auth.auth_config import Account
from src.setup.auth.browser_session import browser_session, own_session, sign_in_here

__all__ = ["Account", "api_headers", "browser_session", "own_session", "sign_in_here"]
