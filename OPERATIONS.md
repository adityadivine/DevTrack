# DevTrack operations runbook

This runbook separates what has been verified on a developer machine from what still
requires hosted staging or production access. Local verification does not close a
deployment gate. See [PLAN.md](PLAN.md) for the current release-gate status.

## Current local evidence

| Area | Verified locally | Still required before public launch |
| --- | --- | --- |
| Health | `/api/health` reports process liveness; `/api/ready` returns 503 until MongoDB is connected | Uptime check and alert routing in the hosting provider |
| Request tracing | Every response carries `X-Request-Id`; error responses include `requestId` and stable `code` values for 404/JSON errors | Log shipping, retention and search in the deployed environment |
| Logs | One JSON request line per response with request ID, method, path without query string, status and duration; no bodies, headers, emails or notes | Central log aggregation, access control and alert thresholds |
| Shutdown | SIGTERM/SIGINT stop accepting connections, close idle sockets, disconnect MongoDB and enforce a 10-second deadline; initial DB connection failure exits nonzero | Termination grace period and rolling deploy behavior on the target platform |
| Backup/restore | JSONL + EJSON backup tool with count verification and guarded restore; automated test restores synthetic records into an empty database and verifies types and counts | Scheduled production backups, encryption at rest, off-host storage, retention policy and a timed restore drill |
| Security headers | `nosniff`, `X-Frame-Options: DENY`, referrer policy and permissions policy on Express responses; secure cookies in production; CSRF checks for cookie writes | TLS/HSTS at the proxy, reviewed Content Security Policy, equivalent headers for static hosting and dependency scanning in hosted CI |
| CI | Workflow runs install, checks, Blink build, audit and integration/browser tests with a MongoDB service container | A successful hosted run on the release commit; branch protection required checks |
| GitHub Pages | Pages workflow builds Blink workers, writes optional API origin and deploys `frontend/` through GitHub Actions; a browser test serves the site from a `/DevTrack/` subpath and checks the demo plus worker loading | The first workflow run on `main`, repository variable configuration if a hosted API is used, and a published-site smoke check |
| Concurrency/scale | Small local read benchmark and single-account latency samples | Representative staging load, distributed rate limits and database saturation monitoring |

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
- Leave `DEVTRACK_AUTH_TOKEN_RESPONSE`, `DEVTRACK_TEST_RATE_LIMITS` and
  `DEVTRACK_DEV_MAIL` off; production ignores the test hooks.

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

Suggested first alerts (thresholds to be calibrated on staging):

- `/api/ready` failing for two consecutive probes over one minute.
- 5xx responses above 1% of requests over five minutes, grouped by `path` pattern.
- p95 request latency above the 400 ms read target or sustained error-budget burn.
- Spike in 401/429 responses on `/login`, `/register`, `/auth/google` or recovery routes.
- MongoDB connection or storage alerts from the database provider.

Alert delivery owner and escalation rota are **not yet assigned**; assign them before
inviting external users. No hosted error-tracking or log-drain service is configured.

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

## Remaining operational work

- Hosted CI run, staging and production deployments with separate databases and secrets.
- First GitHub Pages deployment on `main` and a smoke check of the published URL.
- External uptime alerting, centralized logs/error tracking and an assigned alert owner.
- Automated production backups, retention settings and a timed restore drill.
- Reviewed Content Security Policy compatible with Google Identity Services and the local
  Blink model assets, plus proxy-level TLS/HSTS/rate-limit verification.
