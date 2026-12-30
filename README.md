# DevTrack

> **Blink 2.0 is work in progress.** Local keyword and optional semantic retrieval, a session-scoped vector cache and experimental local AI excerpts are available for testing. The complete LangGraph workflow, reliable generative RAG, and planned AI features remain in development. Follow [BLINK_PLAN.md](BLINK_PLAN.md) for milestones and verification results.

DevTrack brings coding practice, interview preparation, and job applications into one personal workspace. Open **Today** to see which problems need a review, which applications need a follow-up, and what to prepare for upcoming interviews.

## What you can do

| Workspace | What it does |
| --- | --- |
| **Today** | See reviews, application follow-ups, and interview prep. Switch between today, overdue items, and the next seven days. |
| **Practice** | Track problems by platform, difficulty, and status. Add tags, links, and notes. Rate your recall after a review to schedule the next one. |
| **Applications** | View roles as a list or stage board, filter by stage, and sort by follow-up date. Save job descriptions, add interview rounds, build checklists, and link practice problems. See stage changes, reminders, and interview updates in the application timeline. |
| **Study sheets** | Group existing problems into personal study plans. Solving a problem updates every sheet that includes it. |
| **Weekly report** | Compare recorded recall ratings across the last two seven-day periods, see topics that need attention, and open the records behind upcoming deadlines. |
| **Blink** | Get a rule-based prep plan from your saved notes, interview details, and reviews. Optional local semantic search uses an on-device embedding model. Each recommendation links back to its source. |
| **CSV import and export** | Upload or paste a CSV, map columns, and preview invalid or duplicate rows before importing. Retry failed rows or export the records that match your current filters. |

Use **Ctrl+K** or **Cmd+K** to find saved notes and records or jump to a workspace view. DevTrack supports dark and light themes and respects your system’s reduced-motion setting.

## Run locally

**Requirements** are Node.js 22 or newer and npm. The repository's `.nvmrc` selects Node 22 for local development and CI. Start MongoDB for registration and account-backed storage. The sample workspace works without MongoDB.

In PowerShell, from the repository root:

```powershell
cd backend
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run build:blink
npm run dev
```

- [Homepage](http://localhost:3000/)
- [Interactive demo](http://localhost:3000/dashboard.html?demo=1)
- [Try Blink with sample records](http://localhost:3000/dashboard.html?demo=1#assistant)

The demo starts with sample records and saves edits in the current browser. Signed-in records are stored separately in MongoDB. Express serves the frontend and API together, so the default setup needs only one local server.

### GitHub Pages static demo

The published static demo is live at **https://adityadivine.github.io/DevTrack/** (verified 2026-12-30: homepage, `config.js`, demo dashboard and bundled graph worker returned HTTP 200). `.github/workflows/pages.yml` builds the Blink worker bundles and deploys the files in `frontend/` as a GitHub Pages site when changes reach `main` (or from a manual workflow run). The workflow uses the GitHub Actions Pages source and only needs the standard `pages: write` and `id-token: write` permissions.

Without extra configuration, the Pages site serves the homepage and full browser-local demo, including standard and opt-in local Blink search. Account pages need a separately hosted DevTrack API:

- Set the repository variable `PAGES_API_ORIGIN` to the bare HTTP(S) API origin, such as `https://api.example.com` (no path, query or credentials). The workflow writes this value to `frontend/config.js` at deploy time; leave the variable unset to keep same-origin requests.
- Add the Pages origin (for example `https://<user>.github.io`) to the backend `CORS_ORIGINS` allowlist. The Pages frontend uses the bearer-token flow across origins because it cannot read the API's session cookies.
- Set `APP_ORIGIN` to the Pages origin if verification and recovery emails should open the Pages pages, and add the Pages origin to the Google OAuth client if Google sign-in is enabled.

The Pages deployment is static only; it does not host Express, MongoDB or email delivery. The deployment workflow runs automatically once it is present on the default branch.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port. Defaults to `3000`. |
| `MONGODB_URI` | MongoDB connection string. Defaults to `mongodb://127.0.0.1:27017/devtrack`. Use a replica-set or sharded URI (for example MongoDB Atlas) to enable transactional JSON restore and snapshot exports; standalone MongoDB uses the guarded fallback and reports `atomic: false`. |
| `JWT_SECRET` | Legacy bearer-token signing secret. A random per-process value is used locally when omitted. Production requires a unique secret of at least 32 bytes. |
| `JWT_EXPIRES_IN` | Legacy bearer-token lifetime. Defaults to `1d`. |
| `APP_ORIGIN` | Public origin used in email verification and password recovery links. Defaults to `http://localhost:3000`. |
| `SESSION_TTL_DAYS` | Browser session lifetime from 1 to 90 days. Defaults to `7`. |
| `GOOGLE_CLIENT_ID` | Optional web OAuth client ID. Configure the exact frontend origin(s) under Authorized JavaScript origins in your Google application to enable Google sign-in and account linking. |
| `GOOGLE_CERTS_URL` | Non-production contract-test hook only: a local http(s) certificate endpoint for exercising real Google token verification. The server refuses to start with this set when `NODE_ENV=production`. |
| `CORS_ORIGINS` | Comma-separated allowlist for a separately hosted frontend. The local static frontend can run on port 5500 with the API on port 3000. |
| `TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops, from 0 to 5. Defaults to 0. Set this only after verifying the deployment topology and blocking direct access to the app server. |
| `MAIL_ENDPOINT`, `MAIL_API_KEY`, `MAIL_FROM` | Optional HTTP email delivery for verification and recovery links. All three are required; unset or partial configuration disables delivery. The server POSTs `{ from, to: [recipient], subject, text }` with a bearer API key and a 10-second timeout. |
| `DEVTRACK_DEV_MAIL` | Non-production only: set to `1` to write account emails to the gitignored `backend/.mail-outbox` directory instead of sending them. |
| `DEVTRACK_AUTH_TOKEN_RESPONSE` | Non-production test hook: set to `1` to include verification and recovery tokens in API responses. Never enable in production. |
| `DEVTRACK_TEST_RATE_LIMITS` | Automated-test hook: set to `1` to relax per-IP registration, sign-in, recovery and confirmation budgets. Ignored when `NODE_ENV=production`. |

Copy the settings from [backend/.env.example](backend/.env.example). Keep credentials in your local environment.

Same-origin sign-in creates a revocable server session in MongoDB. The session token is stored in a secure, HTTP-only, SameSite=Lax cookie; a readable CSRF cookie is paired with it, and writes require the matching `X-CSRF-Token` header. The separately hosted port-5500 frontend and older API clients continue to use legacy bearer tokens, which can be invalidated from the account page with **Sign out everywhere**. Browser session tokens are sent automatically by same-origin requests, so there is no session token in `localStorage` for the same-origin app.

Open **Account** in the workspace sidebar to review active sessions, revoke individual sessions, export workspace data, link or unlink Google (only with a matching verified email), and delete the account. **Forgot your password?** starts a single-use recovery link at `recovery.html`; verification links open `verify.html`. Email delivery is optional and disabled unless the `MAIL_*` settings are configured. Password resets revoke all existing sessions and legacy tokens for the account.

Registration, sign-in, recovery and confirmation use per-IP budgets stored in MongoDB so counters are shared across API instances, survive process restarts and are cleaned up by a TTL index on the `authratelimits` collection. Each route prefix has its own budget; successful sign-ins do not consume the failed-attempt budget. If MongoDB is temporarily unavailable the store falls back to a per-process in-memory guard instead of failing every auth request. Client IP identification behind a proxy depends on the verified `TRUST_PROXY_HOPS` configuration; a wrong hop count can make addresses unreliable. Shared limits and the fallback have local tests, but multi-instance behavior behind the real proxy topology still needs staging verification. See [Express proxy guidance](https://expressjs.com/en/security/proxies/) and [express-rate-limit](https://github.com/express-rate-limit/express-rate-limit).

## Local staging container stack

For a production-like local rehearsal, `Dockerfile` builds the app with production dependencies, bundled Blink workers, a non-root user and a readiness healthcheck. `docker-compose.staging.yml` runs that image with a single-node MongoDB replica set so transactional restore and atomic exports work. Copy `staging.env.example` to the gitignored `staging.env`, set a unique 32+ byte `STAGING_JWT_SECRET` and any optional Google/mail values, then:

```powershell
docker compose --env-file staging.env -f docker-compose.staging.yml up --build -d
node backend/tools/healthcheck.js --url http://127.0.0.1:3000
node backend/tools/smoke.js --url http://127.0.0.1:3000
node backend/tools/smoke.js --url http://127.0.0.1:3000 --full
docker compose --env-file staging.env -f docker-compose.staging.yml down -v
```

The smoke script checks `/api/health`, `/api/ready` and the demo assets; `--full` also registers a unique synthetic account, signs in, creates and lists a record, exports, deletes the account and confirms it is gone. It reports `exportAtomic: true` on the replica-set stack. The compose port binds to `127.0.0.1`; use an HTTPS reverse proxy for real staging browser/cookie and OAuth checks. Verified locally with Docker Desktop 29.10.2 on 2026-12-30: the image built, both containers reached healthy status, and `smoke.js --full` returned `"exportAtomic": true` before `down -v` removed the stack. See [OPERATIONS.md](OPERATIONS.md) for the full deployment, alert, OAuth and mail runbooks.

## Test the project

From the repository root:

```powershell
npm --prefix backend run check
npm --prefix backend test
```

For integration tests, run DevTrack against a **disposable MongoDB database**, then point the test suite to that server. The suite creates synthetic accounts and exercises persistence, review scheduling, timeline history, account lifecycle and cross-account isolation. The suite registers more accounts than the production per-IP registration budget allows from one loopback address, so the test server needs the non-production test hooks enabled:

```powershell
# Optional transactional tests need a disposable single-node replica set on 27018:
#   mongod --replSet rs0 --port 27018 --bind_ip 127.0.0.1 --dbpath <disposable-empty-directory>
#   node backend/tools/mongo-replica.js mongodb://127.0.0.1:27018

# In the server terminal (development mode, disposable database):
$env:NODE_ENV = 'development'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/devtrack_test'
$env:DEVTRACK_AUTH_TOKEN_RESPONSE = '1'
$env:DEVTRACK_TEST_RATE_LIMITS = '1'
npm --prefix backend run dev

# In the test terminal:
$env:DEVTRACK_TEST_URL = 'http://127.0.0.1:3000'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/devtrack_test'
$env:MONGODB_TRANSACTION_URI = 'mongodb://127.0.0.1:27018/devtrack_tx?replicaSet=rs0'
$env:BLINK_BROWSER_MODULE = "$PWD\backend\node_modules\playwright-core"
$env:BLINK_BROWSER_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm --prefix backend test
```

The suite includes `transactional-import.test.js` (replica-set atomic restore/export concurrency), `auth-rate-limit.test.js` (shared MongoDB counters and local fallback), `google-auth.test.js` and `mail-delivery.test.js` (real RS256/HTTP contract paths against local endpoints), `accessibility.test.js` (contrast, landmarks, keyboard dialogs, skip link and reduced motion), `deployment.test.js` (container/compose configuration plus live health/smoke tools) and the existing API/browser/import/backup checks. Tests that spawn their own server use unique disposable databases so shared rate-limit counters cannot leak between tests. Manual keyboard and screen-reader verification is tracked in [ACCESSIBILITY.md](ACCESSIBILITY.md). Health and smoke commands are `npm --prefix backend run health -- --url http://127.0.0.1:3000` and `npm --prefix backend run smoke -- --url http://127.0.0.1:3000 --full`.

`GET /api/health` reports process health. `GET /api/ready` reports MongoDB readiness. Every response includes an `X-Request-Id` header (an incoming safe ID is reused; otherwise a UUID is generated), and error responses include `requestId` plus a stable `code` for 404 and malformed/oversized JSON bodies. The server writes one JSON request log line per response with path only (no query string), status and duration; request bodies, headers, emails and notes are not logged. See [OPERATIONS.md](OPERATIONS.md) for backup/restore commands, logging, monitoring and rollback runbooks, including which items still require a hosted environment.

The optional browser regression tests use the installed `playwright-core` development dependency and a local Chromium-compatible browser. Set `BLINK_BROWSER_MODULE` to the absolute path of `backend/node_modules/playwright-core`, and `BLINK_BROWSER_EXECUTABLE` to the browser executable. With `DEVTRACK_TEST_URL` pointing to the disposable server, `npm --prefix backend test` also exercises the signed-in retrospective flow. CI builds the Blink workers and runs these browser checks against its MongoDB service.

## Architecture and roadmap

DevTrack uses HTML, CSS, and browser JavaScript. Express serves the app and authenticated API, and Mongoose persists account-scoped records. Study sheets and interview rounds reference existing practice records, so progress stays in sync across views.

The versioned read endpoints `/api/v1/practice`, `/api/v1/applications`, and `/api/v1/sheets` accept a bearer token or session cookie and return `{ items, nextCursor }`. Use `limit` from 1 to 100 (default 50), then pass the returned `cursor` to request the next page. Pages are ordered by descending stable record ID and are owner-scoped. They are not a transactionally frozen snapshot if records change while paging. The dashboard, calendar export and Blink source-freshness check follow these pages at 100 records per page and reject malformed, duplicate or repeating page responses. Legacy `/dsa`, `/applications` and `/sheets` full-list routes remain available for older clients, and writes continue through the existing routes with optional `recordVersion` checks.

Use **Export workspace** in the sidebar or **Export workspace JSON** on the account page to download your account profile, practice records, applications and study sheets as JSON. The file contains private notes and other workspace details; store it carefully. Demo exports contain only demo records. The export excludes credentials. On a replica-set or sharded MongoDB deployment the account and record collections are read in one snapshot transaction and the response reports `atomic: true`; on standalone MongoDB they are queried separately, the response reports `atomic: false`, and concurrent edits may not appear as a single snapshot.

Open **Import** in the workspace to map a CSV spreadsheet or restore a JSON export in **Restore workspace JSON**. JSON restore accepts version 1 `devtrack-workspace` and `devtrack-account-export` files up to 2 MB, validates every record and linked problem ID, and shows a preview of ready, duplicate and rejected rows before asking for confirmation. Duplicate problems (normalized problem and platform), applications (normalized company and role) and study sheets (title) are skipped against both the existing workspace and earlier rows in the file; existing records are never overwritten. Rejected rows are reported without aborting accepted records, unmatched linked problem IDs are removed and counted, and profile fields in account exports are ignored. Signed-in imports are owner-scoped and validated again on the server; cookies require CSRF protection and bearer clients remain supported. Demo restores save only to the labeled browser store. On a replica-set or sharded database the import runs in one transaction, increments an owner `workspaceRevision` to serialize concurrent restores, rolls back on failure and reports `atomic: true`; on standalone MongoDB it writes accepted records one at a time and reports `atomic: false` (retrying the same file skips rows that were already saved).

For local backup and restore drills, `npm --prefix backend run backup -- --out <new-directory>` exports each collection to Extended JSON with a manifest written last, and `npm --prefix backend run restore -- --in <directory> --confirm-database <target-name>` verifies file counts before restoring into an empty database. See [OPERATIONS.md](OPERATIONS.md) for the exact commands, safeguards and production backup requirements.

**Export calendar** downloads an `.ics` file with dated reviews, open-application follow-ups and interview rounds as all-day events. Event titles include problem and company names, so check the privacy settings of any calendar you import into. This is a snapshot, not a live sync; export again after dates change.

See [PLAN.md](PLAN.md) for architecture decisions, verification results, and upcoming milestones such as session hardening, platform sync, and notifications. See [AGENTS.md](AGENTS.md) for repository conventions.

## Developer contact

[Aditya on LinkedIn](https://www.linkedin.com/adityadivine) · [aditya.swe.work@gmail.com](mailto:aditya.swe.work@gmail.com)

## Blink local search

Blink starts in **standard mode**, using on-device BM25 retrieval with Porter stemming, stop-word filtering and a small local domain concept/synonym glossary, plus rule-based suggestions. It does not contact a model provider. Choose **Use local semantic search** to download the Apache-2.0 Xenova/all-MiniLM-L6-v2 model and run embeddings locally in a browser worker. Similarity is approximate and can return unrelated records; check the linked sources. The model is approximately 24 MB in the tested Node cache, plus runtime assets. Model assets are fetched from Hugging Face and WebAssembly runtime files from a CDN. The first download needs an internet connection. No workspace records are included in those asset requests.

Semantic search currently processes up to 150 field chunks per query, sharing that budget across source categories and records. Hybrid ranking is a deduplicated, threshold-gated linear blend: normalized lexical scores (with qualified stem/concept matches) are weighted 0.4 and added to semantic similarity, accepting semantic hits at 0.35 or at 0.30 when a qualified lexical match supports the same record. The shared fusion helper is used by both the browser UI and the offline evaluation. Search falls back to standard mode if the model or graph worker fails. Searches use only the selected source categories. An optional IndexedDB cache stores derived embeddings under a session-scoped hash. Workspace edits clear the cache; sign out or use **Clear Blink vector data** to remove it manually. Before showing results, Blink verifies selected records against the current workspace; if they changed or cannot be verified, reload and try again. When starting from a fresh checkout, build the browser workers after installing dependencies:

```powershell
npm --prefix backend run build:blink
```

Blink's answers are assembled using retrieval, deterministic calculations and rules. The separate **experimental local AI excerpts** option downloads the Qwen2.5 0.5B model and requires WebGPU. It accepts only exact excerpts from bounded, fenced retrieved sources and otherwise falls back to the rule-based result. One browser smoke test returned two validated, cited excerpts. Broader reliability and grounding evaluation remain in progress. See [BLINK_PLAN.md](BLINK_PLAN.md) for remaining work and measured results.

To reproduce offline retrieval measurements with a local MiniLM cache, from `backend`:

```powershell
$env:BLINK_MODEL_CACHE = '<path to the transformers cache>'  # or BLINK_MODEL_PATH to a model folder
$env:BLINK_EVAL_SET = 'paraphrase'                           # or 'holdout'
node blink/evaluate.js
```

The optional browser benchmark (`node blink/benchmark-browser.js`) requires the same `BLINK_BROWSER_MODULE` and `BLINK_BROWSER_EXECUTABLE` variables as the browser tests and reports warm retrieval and graph-worker timings for synthetic workspaces.

With the local MiniLM cache on 2026-12-30, the paraphrase fixture measured lexical 42/50, semantic 43/50 and hybrid 50/50 source recall, with hybrid false positives on 7/50 unrelated queries (lexical 16/50, semantic 7/50). The separate holdout fixture measured lexical 45/50, semantic 47/50 and hybrid 46/50, with hybrid false positives 0/50 (lexical 12/50, semantic 0/50). Both fixtures are synthetic; the concept glossary was tuned while investigating the paraphrase fixture and the holdout was evaluated afterward. The residual 7/50 paraphrase false positives, 4/50 holdout hybrid misses and small fixture size mean the retrieval safety gate is not fully proven even though hybrid recall now exceeds the 90% target on these sets. See [BLINK_PLAN.md](BLINK_PLAN.md) for the exact measurements and limitations.
