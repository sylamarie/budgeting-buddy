# dev/ — development-only files

These files were used while building the app by hand. They are **not part of the app** and the
server never serves them (only `/src`, `/assets` and the landing page are public).

| File | What it is |
|---|---|
| `test-*.html`, `simple-test.html` | Old manual test pages. They were written to be opened through the server, so most of their links no longer work. The automated tests in `tests/` replace them. |
| `login-payload.json` | Example request body for the local demo account (the same login that `README.md` documents). The demo account is created only in development, never in production. |
| `mock-date.json` | Old sample data. Synthetic values only; the password field is a placeholder. |

Do not put real passwords, tokens or personal data in this folder: the repository is public.
