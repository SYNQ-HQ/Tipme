# GitHub secret scanning

Public API step 10 (spec `docs/superpowers/specs/2026-12-16-public-api-design.md`, decisions 6 and 7). GitHub's secret scanning partner programme reports TipMe secret keys found in public repositories, gists, issues and logs to TipMe's endpoint. TipMe then:

- revokes a live secret key at once and emails its owner;
- keeps a test secret key working and emails its owner to roll it;
- records one alert per key and place, shown in Ops → Developers → Leak alerts.

A report sent again records and mails nothing new.

**Status: not enrolled.** The code is ready. The owner enrols TipMe with GitHub, and nothing here says that has happened. Until then, no report arrives from GitHub, and the public docs don't name GitHub.

## What to send GitHub

Email `secret-scanning@github.com` from the owner's address, asking to join the secret scanning partner programme. Include:

| Item         | Value                                                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Secret types | `tipme_live_secret_key`, `tipme_test_secret_key`                                                                                 |
| Patterns     | `\btm_live_sk_[0-9A-Za-z]{49}\b` and `\btm_test_sk_[0-9A-Za-z]{49}\b` (43 random base62 characters, then a 6-character checksum) |
| Endpoint     | `https://open.usetipme.xyz/github/secret-scanning`                                                                               |
| Test account | A TipMe account made for GitHub's checks, with one test secret key                                                               |
| Contact      | The owner's address, for GitHub's questions about false positives                                                                |

Publishable keys (`tm_live_pk_`, `tm_test_pk_`) are not enrolled: they are meant to sit in web pages.

## How the endpoint works

- `POST /github/secret-scanning` on the public host (open.usetipme.xyz). It needs no API key, is left out of the public API reference, and works while the developer API switches are off: a leaked key must stop whatever the switches say.
- **Signature first.** Every report must carry `Github-Public-Key-Identifier` and `Github-Public-Key-Signature`: ECDSA P-256 with SHA-256 over the exact body bytes. The keys come from `GITHUB_SECRET_SCANNING_KEYS_URL` (default `https://api.github.com/meta/public_keys/secret_scanning`). They are kept 24 hours, and an unknown key id fetches the list again, at most once a minute. A report with no signature, an unknown key or a wrong signature is answered 401 and nothing is read.
- **Shape before lookup.** A token that isn't a TipMe key shape with a correct checksum is answered `false_positive` without a database read. A shaped key TipMe never made is `false_positive` too.
- **Body.** Up to 1 MB and 1,000 tokens. The answer lists each token's SHA-256, never the token.
- `GITHUB_SECRET_SCANNING_TOKEN` is optional. It is a GitHub token used only to fetch the key list, if GitHub ever rate-limits the unauthenticated fetch.

Logs carry the number of tokens, how many were found and the public ids (`key_…`) of revoked keys. Never a token or a key.

## Check it on staging before enrolment

The fixture script stands in for GitHub, so you need nothing from them.

1. Make a key pair (the private key stays on your machine):

   ```bash
   cd /path/to/Tipme
   node apps/api/scripts/github-scanning-fixture.mjs keys /tmp/gh-fixture
   ```

2. Host `/tmp/gh-fixture/public_keys.json` where staging can fetch it over https, for example as a secret gist's raw link.
3. On staging, set `GITHUB_SECRET_SCANNING_KEYS_URL` to that link in the server's env file and redeploy (see `docs/runbooks/staging-setup.md`).
4. In the staging dashboard, make a **test** secret key on a staging account and copy it.
5. Send a signed report, with the key in the environment, not on the command line:

   ```bash
   cd /path/to/Tipme
   read -rs TIPME_FIXTURE_TOKEN && export TIPME_FIXTURE_TOKEN
   node apps/api/scripts/github-scanning-fixture.mjs send /tmp/gh-fixture https://<staging public host>/github/secret-scanning
   unset TIPME_FIXTURE_TOKEN
   ```

   Expect `200` and one item labelled `true_positive`. The key keeps working (it is a test key). The owner gets the "found in public" email, and Ops → Developers → Leak alerts shows one row, "Test key: kept, owner told".

6. Send it again: still `200`. No second alert and no second email.
7. Without `TIPME_FIXTURE_TOKEN`, the script sends a token TipMe never made: expect `false_positive`.
8. Put `GITHUB_SECRET_SCANNING_KEYS_URL` back to the default, redeploy, and delete the gist and `/tmp/gh-fixture`.

Don't send a live secret key you still need: it is revoked at once, as a real report would do.

## When an alert comes in

Ops → Developers → Leak alerts lists each one, newest first. A live key is already revoked and its owner emailed. Open the alert, check the owner has a new key (Key lookup), and mark it handled with a note. A test key was kept, and its owner gets at most one email a key a day however many places it shows up. If the owner doesn't roll it, open the alert and choose **Revoke key…**: Key lookup opens on that key with the revoke sheet, where you pick a reason and write a note for the owner (needs developers.manage). Alerts are kept one year.

## After enrolment

- Add GitHub's name to "If a key leaks" in `apps/docs/content/docs/guides/api-keys.mdx`, then deploy the docs (see `docs/runbooks/docs-site.md`).
- Record the enrolment date here.
