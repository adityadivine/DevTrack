# DevTrack operations runbook

This runbook separates what has been verified on a developer machine from what still
requires hosted staging or production access. Local verification does not close a
deployment gate. See [PLAN.md](PLAN.md) for the current release-gate status.

## Current local evidence

| Area | Verified locally | Still required before public launch |
| --- | --- | --- |
| Health | `/api/health` reports process liveness; `/api/ready` returns 503 until MongoDB is connected. `backend/tools/healthcheck.js` checks both and is also the container healthcheck. | Uptime check and alert routing in the hosting provider |
| Smoke | `backend/tools/smoke.js` checks health/readiness plus the public demo assets; `--full` registers, signs in, creates, lists, exports and deletes one synthetic account and verifies it is gone. | Run the smoke command against hosted staging after each deploy and record the result |
| Request tracing | Every response carries `X-Request-Id`; error responses include `requestId` and stable `code` values for 404/JSON errors | Log shipping, retention and search in the deployed environment |
| Logs | One JSON request line per response with request ID, method, path without query string, status and duration; no bodies, headers, emails or notes | Central log aggregation, access control and alert thresholds |
| Shutdown | SIGTERM/SIGINT stop accepting connections, close idle sockets, disconnect MongoDB and enforce a 10-second deadline; initial DB connection failure exits nonzero | Termination grace period and rolling deploy behavior on the target platform |
| Backup/restore | JSONL + EJSON backup tool with count verification and guarded restore; automated test restores synthetic records into an empty database and verifies types and counts | Scheduled production backups, encryption at rest, off-host storage, retention policy and a timed restore drill |
| Security headers | `nosniff`, `X-Frame-Options: DENY`, referrer policy and permissions policy on Express responses; secure cookies in production; CSRF checks for cookie writes | TLS/HSTS at the proxy, reviewed Content Security Policy, equivalent headers for static hosting and dependency scanning in hosted CI |
| Authentication throttles | MongoDB-backed shared store (`authratelimits` collection, atomic pipeline counters, TTL on `resetAt`, separate register/signin/recovery/confirm prefixes) with a per-process fallback if the database is unavailable; shared-instance test passes | Verify shared counters behind the real proxy topology and load-balanced instances |
| CI | Workflow runs install, checks, Blink build, audit, a disposable MongoDB replica set on port 27018 and integration/browser tests. Hosted `DevTrack checks` passed on `47bdedb` for both the push and pull-request events on PR #3 (and on `09cf342` for merged PR #2). | Enable branch protection required checks before merging external contributions |
| GitHub Pages | Pages workflow builds Blink workers, writes optional API origin and deploys `frontend/` through GitHub Actions. Verified live on 2026-12-30: `https://adityadivine.github.io/DevTrack/` returned 200 for the homepage, `config.js`, demo dashboard and bundled graph worker. A browser test serves the site from a `/DevTrack/` subpath and checks demo plus worker loading. | Set `PAGES_API_ORIGIN` only if the static demo should connect to a hosted API; run a browser smoke against that hosted API |
| Local staging stack | `Dockerfile` builds a non-root production image with Blink workers and a readiness healthcheck. `docker-compose.staging.yml` runs the web image with a single-node Mongo replica set and init job. Verified locally on 2026-12-30 with Docker Desktop 29.10.2: image built, both containers healthy, healthcheck and `smoke.js --full` passed with `exportAtomic: true`, then the stack and volume were removed. | Hosted staging/production deployment with separate databases and secrets |
| JSON import/export atomicity | On a replica set/sharded cluster, workspace import runs in a transaction and serializes concurrent restores through the owner's `workspaceRevision`; account export reads one snapshot transaction. Responses report `atomic: true`. Standalone MongoDB falls back to per-record import and multi-query export with `atomic: false`. Replica-set test passed locally. | Confirm the hosted database is a replica set or sharded cluster, and repeat the concurrency check in staging |
| Accessibility | Automated browser audit covers contrast, accessible names, heading order, overflow, reduced motion, skip link, dialog focus traps/return and chart alternatives, including the signed-in account page. Manual keyboard/screen-reader checklist is in [ACCESSIBILITY.md](ACCESSIBILITY.md). | A human completes the manual keyboard and screen-reader audits and signs off in `ACCESSIBILITY.md` |
| Concurrency/scale | Small local read benchmark and single-account latency samples | Representative staging load and database saturation monitoring |

## Required production configuration

Set these through the hosting secret store, never in commits or logs:

- `NODE_ENV=production`, `PORT`, `MONGODB_URI` (dedicated database and least-privilege
  credentials), and `JWT_SECRET` (random, at least 32 bytes).
- `APP_ORIGIN` as the public HTTPS origin, `CORS_ORIGINS` for the exact allowed browser
  origins (including the separate port-5500 static origin if used), and
  `TRUST_PROXY_HOPS` only when the app is reachable exclusively through that many
  verified proxies. Keep `trust proxy` at zero otherwise.
- `GOOGLE_CLIENT_ID` only after adding the deployed origin to the Google console.
- Mail delivery variables (`MAIL_ENDPOINT`, `MAIL_API_KEY`, `MAIL_FROM`) so verification
  and password-recovery links are actually delivered.
- A replica-set or sharded `MONGODB_URI` (MongoDB Atlas clusters qualify) so workspace
  import/export requests use transactions. Standalone MongoDB still works but reports
  `atomic: false` and restores records one at a time.
- Leave `DEVTRACK_AUTH_TOKEN_RESPONSE`, `DEVTRACK_TEST_RATE_LIMITS`, `DEVTRACK_DEV_MAIL`
  and `GOOGLE_CERTS_URL` off; production ignores the test hooks, and the server refuses
  `GOOGLE_CERTS_URL` in production.

Terminate TLS at the reverse proxy and forward the original scheme and host so secure
cookies and same-origin checks behave correctly. Confirm probe paths: liveness
`/api/health`, readiness `/api/ready` (HTTP 503 when MongoDB is unavailable).

## Logging and monitoring

The server writes one JSON access line per request to standard output:

```json
{"time":"2026-01-02T03:04:05.000Z","level":"info","event":"http_request","requestId":"...","method":"GET","path":"/api/v1/practice","status":200,"durationMs":8.2}
```

`level` is `error` for 5xx, `warn` for 4xx and `info` otherwise. Query strings are
stripped so reset or verification tokens never reach logs. Unhandled errors log only the
error class name with the request ID; private fields and request bodies are not logged.
Clients and support can quote `X-Request-Id` or the `requestId` in an error response.

### Alert policy and ownership (placeholders to assign)

Thresholds below are initial suggestions to calibrate on staging. Every row needs a
named owner, a delivery channel and a scheduled test before external users are invited.

| Alert | Suggested condition | Suggested severity | Response | Owner / escalation |
| --- | --- | --- | --- | --- |
| Readiness failure | `/api/ready` fails for two consecutive probes over one minute | Page | Check database provider status; restart/replace instance; roll back if deploy-correlated; run `/api/ready` and smoke check | **UNASSIGNED** — primary on-call + database owner |
| 5xx rate | 5xx responses above 1% of requests over five minutes, grouped by `path` pattern | Page | Inspect JSON logs by `requestId`; roll back last deploy if new; preserve logs before restart | **UNASSIGNED** — web service owner |
| Latency/error budget | p95 read latency above 400 ms or sustained error-budget burn | Ticket, page if customer-visible | Check DB saturation, connection pool, slow queries, rate-limit 429s; scale or roll back | **UNASSIGNED** — performance owner |
| Auth abuse spike | Spike in 401/429 on `/login`, `/register`, `/auth/google` or recovery routes | Warn/page if availability impacted | Inspect proxy client IPs and `authratelimits` counters; tighten proxy/WAF limits; verify trusted proxy hops | **UNASSIGNED** — security owner |
| Database health | Connection failures, storage high-water mark, backup failure or TTL/index errors | Page for availability; ticket for storage | Follow database provider runbook; confirm backups; do not delete collections to recover space | **UNASSIGNED** — database owner |
| Import/export failures | Repeated 5xx or `transaction` aborts on `/api/v1/account/import` / `export` | Ticket | Check replica-set primary and write concern, version drift and retry logs | **UNASSIGNED** — data integrity owner |
| External integrations | Mail delivery failure or Google certificate/verification errors | Ticket | Check provider status, credentials and feature flag; disable integration if needed | **UNASSIGNED** — accounts owner |

No alert delivery channel, paging service, hosted error tracker, log drain, incident
commander or escalation rota is configured yet. Before inviting external users:
assign the owners above, route alerts to a monitored channel with a tested delivery,
record retention/access rules, and run one synthetic alert through the on-call path.

## Backup and restore

### What the data contains and how long it is kept

MongoDB holds account profiles, revocable session and verification token hashes, practice
records (including private notes), applications (notes, descriptions, interview rounds and
timeline) and study sheets. Session and auth-token documents expire through TTL indexes;
account deletion removes the user's records, sessions and auth tokens immediately.
Application logs should follow the hosting retention policy and never include record bodies.
Backups contain private workspace data and must be encrypted, access-controlled and
expired under the same retention policy chosen for the deployment. Development mail files
in `backend/.mail-outbox/` are local-only and excluded from git.

### Local drill (verified)

The bundled tool writes one JSONL file per collection using MongoDB Extended JSON
(preserving ObjectId, Date and numeric types) and a `manifest.json` last, so an interrupted
backup is incomplete. Use an empty backup directory and always restore into a dedicated
database first:

```powershell
# Back up a disposable source database into a new folder
npm --prefix backend run backup -- --uri "mongodb://127.0.0.1:27017/devtrack_test_session" --out "$env:TEMP\devtrack-backup"

# Restore into a separate database; the confirmation must match the target name exactly
npm --prefix backend run restore -- --uri "mongodb://127.0.0.1:27017/devtrack_restore_check" `
  --in "$env:TEMP\devtrack-backup" --confirm-database devtrack_restore_check
```

Restore validates every backup file against the manifest before changing the target.
It refuses to overwrite non-empty collections unless `--replace` is passed, and reports
per-collection counts after verifying them. Indexes are not stored in the backup; the
application recreates Mongoose indexes on startup. The automated test
`backend/test/backup-restore.test.js` exercises backup, confirmed restore, count and type
verification, repeat-restore refusal, explicit replacement and rejection of a corrupt
file without clearing the target.

### Production schedule and drill

1. Enable automated daily snapshots/backups in MongoDB Atlas or run `mongodump` on the
   managed host (the JSONL tool is intended for local drills and small databases; it
   loads each collection in memory). Keep at least one off-host encrypted copy.
2. Record the backup completion time and verify restore into a scratch database at least
   monthly and before risky migrations. Compare collection counts and spot-check one
   account's owned records through the API.
3. Before restoring production, stop writers or enter maintenance mode, take a fresh
   safety snapshot, restore into a new database, verify counts, then point `MONGODB_URI`
   at the restored database and restart. Never run `--replace` against a live database
   without a fresh snapshot.

## Rollback

- **Application code:** deploy immutable images or commits. To roll back, redeploy the
  previous known-good image/commit, confirm `/api/ready` and run a sign-in plus record
  read/write smoke test. Keep the previous image available until the new release has
  been verified.
- **Schema/data changes:** current models are additive and Mongoose creates indexes on
  startup. Before any migration, take a backup and rehearse both the migration and
  restore on a copy. If a new release wrote incompatible data, roll back the app first
  and restore the pre-deploy backup only after confirming the old app works against it.
- **Feature flags:** optional integrations (Google sign-in, mail delivery, local AI
  excerpts) are configuration/UI opt-ins. Disable the relevant environment variables or
  feature flag and redeploy without deleting user data.

Rollback for hosted deployments has not been rehearsed because no staging or production
environment is configured in this repository.

## GitHub Pages deployment

The Pages workflow (`.github/workflows/pages.yml`) is the static-site release path.
It runs on pushes to `main` and by manual dispatch, installs the backend build
dependencies, bundles the Blink workers, writes `frontend/config.js`, and uploads only
the `frontend/` directory as the Pages artifact. It requires the repository's Pages
source to be set to **GitHub Actions** and does not require a paid service.

- Leave the `PAGES_API_ORIGIN` repository variable unset for a demo-only site. All
  requests stay on the Pages origin.
- To connect account features, set `PAGES_API_ORIGIN` to a bare HTTP(S) origin. The
  deployed frontend then sends API requests to that origin using bearer tokens and
  `credentials: omit`. Add the Pages origin to the API's `CORS_ORIGINS`, keep
  `JWT_SECRET` and mail configuration in the API environment, and use HTTPS for both
  origins. Never place API keys or mail credentials in the Pages repository variable.
- Update `APP_ORIGIN` and the Google OAuth authorized origins if the Pages site hosts
  verification, recovery or Google sign-in pages.
- After deployment, open the published homepage, follow **Try the demo**, run one
  standard Blink query, and confirm there are no asset requests outside the
  `/DevTrack/` project path (browsers may request `/favicon.ico` separately). This
  local workflow and subpath behavior are covered by a browser test; a published run
  still needs to be confirmed in GitHub.

## Local staging container stack

`Dockerfile` builds a production-like image (`node:22-bookworm-slim`, production
dependencies only, Blink workers built from source, non-root `node` user, readiness
healthcheck). `docker-compose.staging.yml` runs that image against a disposable
single-node MongoDB replica set so atomic import/export and transactions work like
production. Copy `staging.env.example` to the gitignored `staging.env`, fill in a
unique `STAGING_JWT_SECRET` of at least 32 random bytes and any optional Google/mail
settings, then from the repository root:

```powershell
Copy-Item staging.env.example staging.env
# Edit staging.env and replace STAGING_JWT_SECRET before starting.
docker compose --env-file staging.env -f docker-compose.staging.yml up --build -d
docker compose --env-file staging.env -f docker-compose.staging.yml ps
node backend/tools/healthcheck.js --url http://127.0.0.1:3000
node backend/tools/smoke.js --url http://127.0.0.1:3000
node backend/tools/smoke.js --url http://127.0.0.1:3000 --full
# Stop and remove the synthetic staging database when finished:
docker compose --env-file staging.env -f docker-compose.staging.yml down -v
```

The compose port binds to `127.0.0.1` only. The smoke tool creates one uniquely named
synthetic account (`@example.test`), checks registration, login, record creation,
paginated listing, export and deletion, and removes the account even when a later
step fails. It does not print credentials or tokens. On the replica-set stack, the
full smoke output should report `"exportAtomic": true`. The Compose stack is a local
rehearsal, not a hosted environment: local HTTP is not TLS, and production cookies
are marked `Secure`, so browser sign-in verification needs an HTTPS reverse proxy.
Keep `STAGING_TRUST_PROXY_HOPS=0` unless the app is reachable exclusively through
that many verified proxies.

Verified locally on 2026-12-30 with Docker Desktop 29.10.2: the image built with
production dependencies (`npm ci --omit=dev` reported 0 vulnerabilities), the
replica set initialized, `mongo` and `web` reached healthy status, `healthcheck.js`
and `smoke.js` passed, and `smoke.js --full` returned `"exportAtomic": true`; the
stack was then removed with `down -v`. This proves the local container and Compose
path; it does not replace hosted staging/production verification with real secrets,
TLS and monitoring.

## Google OAuth and real email setup

### Google sign-in and account linking

1. In Google Cloud Console create an OAuth 2.0 **Web application** client. Add each
   exact browser origin under **Authorized JavaScript origins** with scheme, host
   and optional port, no path or trailing slash: local `http://localhost:3000`, the
   staging origin and/or `https://adityadivine.github.io` if static Pages account
   pages use the hosted API. No client secret is required for this ID-token flow.
2. Set `GOOGLE_CLIENT_ID` on the API (or `STAGING_GOOGLE_CLIENT_ID` in
   `staging.env`) and restart. `/api/config` exposes the client ID; when unset the
   Google button is not rendered. `GOOGLE_CERTS_URL` is a non-production contract
   test hook only and the server refuses to start with it when `NODE_ENV=production`.
3. Verify in staging with a real Google account: first sign-in creates an account
   keyed by stable `sub`; a second sign-in reuses that account; unverified email,
   wrong audience/issuer and tampered tokens return 401; a password account with the
   same email is not auto-merged (`GOOGLE_LINK_REQUIRED`), but can link after
   signing in with the same verified email; unlink clears the link when a password
   remains; account deletion removes the link.
4. Local contract coverage (`backend/test/google-auth.test.js`) uses a local HTTP
   certificate endpoint and the real `google-auth-library` RSA verification path.
   Live Google console credentials and a real browser consent flow remain external
   verification steps.

### HTTP email delivery

All three of `MAIL_ENDPOINT`, `MAIL_API_KEY` and `MAIL_FROM` are required to enable
delivery. The server POSTs JSON `{ from, to: [recipient], subject, text }` with
`Authorization: Bearer $MAIL_API_KEY` and a 10-second timeout; the endpoint must
return a 2xx status. Missing configuration disables mail (registration still
succeeds and returns `verificationSent: false`; recovery responses stay generic).
Review the mail provider's terms and configure a sending domain with SPF/DKIM/DMARC
before live use. Local development can use the gitignored file outbox with
`DEVTRACK_DEV_MAIL=1`; `backend/test/mail-delivery.test.js` verifies real HTTP
delivery, token single-use, recovery session revocation and provider outage
reporting against a local HTTP endpoint. Staging acceptance still requires a real
inbox: register, click the verification link, request recovery, set a new password,
and confirm old sessions are revoked. Check secrets are stored only in the hosting
secret store/`staging.env`, not commits or logs.

## Rate-limit store and transactions

- **Shared auth limits:** register, sign-in, recovery request and confirmation use
  the `authratelimits` MongoDB collection with one key per prefix and client key,
  atomic pipeline increments, a TTL index on `resetAt`, and a per-process in-memory
  fallback if MongoDB is temporarily unavailable. Counters therefore survive a
  process restart and are shared by multiple API instances using the same database.
  Successful sign-ins are decremented out of the sign-in budget. Proxy client IPs
  are derived from `TRUST_PROXY_HOPS`; verify that value against the actual proxy
  topology and block direct access to the app port. `DEVTRACK_TEST_RATE_LIMITS=1`
  is ignored in production and exists only for synthetic test runs.
- **Transactional JSON restore and atomic export:** `GET /api/v1/account/export`
  reads the account profile and all record collections in one snapshot transaction
  on a replica set/sharded cluster. `POST /api/v1/account/import` runs planning and
  writes in one transaction, increments the owner's `workspaceRevision` to serialize
  concurrent restores, rechecks duplicates under the transaction and rolls back on
  failure; responses include `atomic: true`. On standalone MongoDB the server keeps
  the non-transactional per-record path and returns `atomic: false`. CI starts a
  disposable single-node replica set on port 27018 and runs
  `backend/test/transactional-import.test.js` with
  `MONGODB_TRANSACTION_URI=mongodb://127.0.0.1:27018/devtrack_tx?replicaSet=rs0`.
  Local verification passed on the replica set; production must use a replica-set
  or sharded database and repeat the concurrent restore/export check in staging.

## Remaining operational work

- Review and merge PR #3 (hosted `DevTrack checks` passed on `47bdedb` for both
  push and pull-request events); enable branch protection required checks.
- Provision hosted staging and production environments with separate databases,
  replica-set `MONGODB_URI`, secrets and HTTPS/TLS termination; run the hosted
  smoke with `exportAtomic: true` and multi-instance rate-limit verification.
- External uptime alerting, centralized logs/error tracking, alert delivery channel
  and assignment of every owner in the alert table above.
- Automatic production backups, retention settings and a timed restore drill.
- Live Google OAuth client and real email domain/inbox verification in staging.
- Human keyboard and screen-reader sign-off in [ACCESSIBILITY.md](ACCESSIBILITY.md).
- Reviewed Content Security Policy compatible with Google Identity Services and the local
  Blink model assets, plus proxy-level TLS/HSTS/rate-limit verification.
