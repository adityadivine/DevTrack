# DevTrack

Track coding practice and job applications in one workspace. Log problems with status, tags, links and private notes, set review dates, and manage application stages and follow-ups. The overview shows recent practice, activity and upcoming actions.

Open an application to manage interview rounds, linked practice problems, checklists and history. Log a recall rating in a problem editor to schedule the next review. Study sheets reference the same problem records, so completing a problem updates every sheet that contains it.

Blink, the prep assistant, searches workspace records in the browser and shows a short, rule-based plan with source links. It works without a hosted model, API key or paid service. The weekly report uses the last seven calendar days of recall ratings and upcoming deadlines. Import CSV supports header mapping, a review step and retrying failed rows. It matches duplicates by problem and platform or by company and role.

The workspace has an interactive demo with sample records. Changes made in the demo are saved separately in the current browser. Signed-in workspaces store data in MongoDB.

## Run locally

Install Node.js 22 or newer and MongoDB. Start MongoDB locally for an account-backed workspace.

```powershell
cd backend
npm ci
Copy-Item .env.example .env
npm run dev
```

Open [DevTrack](http://localhost:3000/) or the [interactive demo](http://localhost:3000/dashboard.html?demo=1). Open the demo while the server is running even if MongoDB is unavailable. Use **Ctrl+K** or **Cmd+K** to search record titles and notes or open workspace actions.

### Configuration

| Variable | Purpose |
| --- | --- |
| PORT | HTTP port, defaults to 3000 |
| MONGODB_URI | MongoDB connection string, defaults to the local devtrack database |
| JWT_SECRET | Secret for signing sessions. Required in production. A random per-process value is used in development when omitted |
| JWT_EXPIRES_IN | Current token lifetime, defaults to 1d |
| GOOGLE_CLIENT_ID | Optional Google web OAuth client ID. Configure the browser's origin in your Google application |
| CORS_ORIGINS | Allowed origins for a separately hosted development frontend. The built-in server serves frontend and API together |

To use a separate local static frontend, serve the frontend directory on port 5500 and run the API on port 3000. The same-origin setup supports custom ports without a separate frontend server.

## Verify changes

```powershell
npm --prefix backend run check
npm --prefix backend test
```

Use a disposable database for the integration test. It registers synthetic users against the running server and removes the test tracker entries after verification.

```powershell
$env:DEVTRACK_TEST_URL = 'http://127.0.0.1:3000'
npm --prefix backend test
```

The HTTP endpoints /api/health and /api/ready report process status and database readiness.

## Architecture and release status

The UI uses HTML, CSS and browser JavaScript. Express serves both UI and API, while Mongoose persists user-scoped records. Existing records and old numeric record URLs remain supported. New workspace links prefer MongoDB IDs.

See [PLAN.md](PLAN.md) for the feature inventory, architecture, milestones and verification notes. Production session hardening, supported platform sync, notifications, public profiles and grounded AI are tracked there. Contributions and workspace conventions are described in [AGENTS.md](AGENTS.md).
