# DevTrack product and engineering plan

## Product outcome

DevTrack is a private workspace for developers preparing for interviews and managing a job search. When someone opens it, they should see what to practise, what to follow up on, and whether their effort is moving either goal forward. A user should be able to log a problem or application quickly, find it again, and pick up the next action without maintaining a separate spreadsheet.

Primary users are students preparing for placements, developers running an active job search, and developers maintaining a practice routine. Explore a demo before signup, create a private workspace, log one problem and one application, set a review or follow-up, and return to a useful dashboard. Existing users must keep their records and be able to continue signing in.

### Product references

- Use persistent workspaces, question sheets and review notes as benchmarks for practice depth. [Codolio feature overview](https://codolio.com/help-center/article/key-features-overview)
- Make study progress visible by topic and collection, with a clear next problem. [LeetCode Study Plan](https://leetcode.com/studyplan/)
- Treat an application stage as a prompt for a next action and keep the follow-up date with the record. [Teal job tracking guide](https://help.tealhq.com/en/articles/14435727-how-to-track-your-job-applications)

## Repository baseline

Local main tracks origin/main on github.com/adityadivine/DevTrack. GitHub HEAD matched local commit 6b1e1ad at planning time. The project uses static HTML, CSS and browser JavaScript, with one Express server and MongoDB through Mongoose. Email and Google sign-in issue bearer tokens. Problems and applications are scoped by a user ID. The dashboard exposes two basic lists, forms, and all-time counts. Editing uses prompts, error handling is inconsistent, and the frontend assumes a local API. There is no production migration, release pipeline, scheduling worker, or AI retrieval layer in the baseline.

Keep the existing stack for the first release. Split the frontend by responsibility as the workspace grows and split server routes, models and configuration by domain. Evaluate a framework after navigation, shared state or build requirements justify the migration.

## Milestone 1 — A useful workspace

- [x] Replace the dashboard with a responsive overview, practice view and applications view. Put the primary action next to the current task. Use high-contrast typography, a distinct navigation rail, an activity chart, and a compact timeline of next actions. Match mobile content order to desktop priorities.
- [x] Use reusable add/edit dialogs with explicit form errors and saved confirmation. Preserve inputs after rejection. Support keyboard operation and return focus when closing. Require confirmation for deletion.
- [x] Extend problems with practice state, tags, link, personal notes, and next review date. Treat legacy problems as solved. Record solved time for new and updated problems so recent activity reflects solves rather than routine edits.
- [x] Extend applications with saved and withdrawn stages alongside the existing stages, a posting link, notes, and a next-action date. Count open applications separately and group pipeline counts by stage.
- [x] Add search and filters per view, meaningful empty states, and a retry path when the service is unavailable. Show overdue and due-soon records and make them editable from the overview.
- [x] Provide an explicitly labeled sample workspace that runs without an account or database. Keep sample changes in a separate browser store.
- [x] Serve the frontend and API on the same origin while keeping the separate localhost frontend usable. Verify at two viewport widths and exercise create, update, filters and delete.

## Milestone 2 — Persistence and production foundations

- [ ] Introduce stable server IDs for resource routes. Accept legacy IDs during transition and test existing duplicates before adding unique constraints. Keep public problem URLs and provider IDs separate from owned record IDs.
- [ ] Move authenticated lists to cursor pagination using a stable sort and owner-prefixed indexes. Ship a versioned API contract with allowlisted fields, bounded strings and arrays, well-defined date semantics, stable error codes, and record ownership tested for read, search, update and delete.
- [ ] Store date-only reminders against an explicit user timezone. Store activity events as UTC instants. Record append-only solve, review, application stage and interview events. Derive summaries from those events or rebuildable aggregates.
- [ ] Move browser authentication to revocable server sessions in secure, HTTP-only cookies. Define expiration, rotation, logout, CSRF protection and rate limits. Preserve a migration path for current accounts. Add email verification and account recovery. Use Google's stable subject ID and an explicit, verified flow for linking accounts.
- [ ] Separate liveness and readiness, verify the database and required configuration at startup, and handle graceful shutdown. Use request IDs, structured logs and error monitoring. Keep credentials, notes, résumés and request bodies out of logs.
- [ ] Create development and production env examples, deterministic demo data, a CI workflow and separate staging and production deployments. Pin supported runtime versions. Document alert owners, data retention, backup schedules, restore drills and rollback.
- [ ] Add account export and deletion. Cascade deletions into events, provider connections, search indexes, queued jobs and AI storage. Document retention periods and who can access each data store.

## Milestone 3 — Practice and career workflows

| Feature | Delivery | Acceptance |
| --- | --- | --- |
| Practice sheets | User collections, ordered groups, reusable problem references and progress by group | A problem can belong to several sheets with one personal status and note |
| Revision | Review queue, confidence rating, configurable intervals and review history | Completing a review advances its next date once, even after a retry |
| Analytics | Weekly goals, timezone-aware activity, trends by topic and difficulty, practice versus application activity | Counts reconcile with records and each metric exposes its time window |
| Application pipeline | List and accessible board, saved filters, stage history, interview rounds and contacts | A stage change records the previous stage and date, with a keyboard path for every move |
| Interview prep | Per-role checklist, description, rounds and links to owned practice items | A user can open an interview and see tasks, dates and practice references |
| Calendar | In-app reminders, opt-in email and calendar export | Date changes update existing reminders and retries produce one notification |
| Import and export | CSV preview, column mapping, validation, JSON export and guarded JSON restore | Re-importing the same file identifies duplicates and reports rejected rows |
| Connected platforms | GitHub repository picker, supported competitive coding providers and manual import | Display source, last successful sync and partial failures. Review official access, quotas and terms before implementing each connector |
| Portfolio | Opt-in public profile, selected repositories, explicit publish preview | Private applications, personal notes and private repositories remain private. Unpublishing removes public access |
| Contest calendar | Provider-backed events with timezone, registration link and reminder | Show event changes and stale provider data. Keep external registration user-initiated |

## Milestone 4 — Grounded AI

### Start with questions people already have

- “Which problems should I review for my upcoming interview?” Retrieve the selected role, relevant practice notes and review items.
- “What did I struggle with in graph problems?” Answer from a user's practice notes with links back to the original problem.
- “Help me prepare for this role.” Produce a checklist from the user's pasted description, verified practice history and interview notes. Label suggestions and missing information.
- Draft a weekly recap or follow-up message from selected records. Present editable drafts for review and keep delivery user-initiated.

### Retrieval, generation and user control

1. Ship private lexical search first. Prove owner-scoped source selection, deep links and reliable indexing with notes and descriptions. Add a small, evaluated retrieval-augmented generation pilot after the source model and permissions are stable.
2. Give users an opt-in with provider disclosure and a per-source inclusion toggle. Initially ingest plain text from explicitly selected problem notes and application descriptions. Keep résumé upload and third-party fetching out of the pilot.
3. Store an indexed source reference with owner ID, type, ID, revision and chunk offsets. Use idempotent jobs keyed by owner, source and revision. Re-index edits and remove stale or deleted chunks. Apply owner and source filters at retrieval and reauthorize records before assembling the prompt or resolving citations.
4. Benchmark lexical retrieval against vector and hybrid retrieval on the same evaluation set. Consider MongoDB Atlas Vector Search if the deployment supports it. Record embedding model/version and dimension, then use a versioned index for rebuilds.
5. Use record queries for deterministic totals and dates, retrieval for supporting text, and a bounded generation request for synthesis. Require citation IDs from the supplied context and resolve links on the server. When sources are insufficient, show that and offer relevant records. Render output as safe text or sanitized Markdown.
6. Treat retrieved text as untrusted data. Give the model read-only context, separate instructions from sources, and omit execution tools. Apply per-user quotas, request timeouts and token budgets. Degrade to search if generation is disabled, rate-limited or unavailable.
7. Add a synthetic evaluation fixture with overlapping records across users, changed and deleted sources, empty answers, hostile text in notes, and contrasting date windows. Run it against every prompt, model or retrieval change. Track source recall, citation accuracy, unsupported claims, latency and request cost.

### AI release gate

Require zero cross-account disclosures in the isolation suite, citations that resolve only to visible owned sources, and at least 90% expected source recall on the initial labeled evaluation set. Establish a token and monthly cost cap before enabling the provider. Verify opt-out, stale index handling, deletion, insufficient evidence and provider outages in staging. Enable for a limited beta cohort through a feature flag.

## Launch criteria and operating targets

- Two test users can register, sign in, log and edit both kinds of records, schedule a follow-up, and sign out. Cross-account requests fail. Run email, Google and legacy-data flows in staging.
- Keyboard users can navigate the workspace, read charts through equivalent values, operate filters and dialogs, and recover from errors. Check contrast, reduced motion, 360 px mobile and 1440 px desktop, and test a screen reader on the critical workflow.
- Verify a large account test fixture, repeat requests, concurrent edits, duplicate imports and a provider outage. Set initial targets of p95 under 400 ms for indexed reads under a representative staging load and p95 under 2 seconds for workspace interactivity on a defined mobile profile. Revisit after measuring real usage.
- Verify tests, lint and dependency checks in CI. Test restart and restore from a backup with reconciled record counts. Confirm rollback for each migration. Enable uptime and error alerts before signing up external users.
- Measure first-session activation, weekly practice and follow-up completion, import success, and AI citation feedback. Capture aggregate product events with explicit retention and no private source content.
- Release sequence is local preview, staging with synthetic data, private beta, then public signups. Production readiness depends on passing these gates.

## Working order

1. Confirm the GitHub connection and save this plan.
2. Deliver the dashboard and the richer tracker fields together, with a runnable demo and backwards-compatible records.
3. Verify the first slice and record what was exercised in this file.
4. Establish security, migrations and staging before beta data. Ship practice and application depth in thin slices while those foundations progress.
5. Prove private search, then enable the opt-in AI pilot. Add more connectors and publication features once their privacy and failure paths are tested.

## Milestone map and feature inventory

The near-term product is one working practice-to-interview workflow. Each later phase adds a workflow with a real storage and permission boundary.

| Phase | Priority and dependency | Work and acceptance |
| --- | --- | --- |
| Audit and baseline | P0 | Verify origin and baseline, inventory first-party files, use an isolated database and document release gaps |
| Workspace and core trackers | P0 | Add working practice and applications views, a labeled demo, goals snapshot, action queue, desktop and mobile states, then a command palette and linked global search |
| Engineering foundation | P0 | Extract config, database lifecycle, HTTP errors, domain modules and contract tests. Add CI, containers, migration tooling and staging |
| Authentication and onboarding | P0 beta gate | Implement sessions, email recovery, OAuth identities, preferences, data export and deletion. Save optional onboarding for roles, languages, target companies, time budget, experience, timezone and goals |
| Practice and notes | P1 | Add attempts, solve method, confidence, time, bookmarks, collections, topic filters, solution snippets and complexity, mistake notes and related problems. Build standalone searchable notes with folders, tags, revisions and links. Validate a single note edit across all views |
| Roadmaps and revision | P1 | Publish original topic collections with licensed or user-imported links, prerequisites, progress, estimated work, daily and weekly targets. Add graded revision and calendar. Ensure one solved problem updates all linked roadmaps |
| Integrations and analytics | P1 | Start with permitted GitHub and Codeforces data, then evaluate LeetCode, GitHub contributions, AtCoder, CodeChef, GeeksforGeeks, HackerRank, InterviewBit and Code360 independently. Support manual import when endpoints are unavailable. Ship time, topic, difficulty, language, heatmap and contest views with sources and freshness |
| Application management | P1 | Add company records, contacts, priorities, location, compensation, job URL and description, stages and timelines, list and accessible board, bulk actions, duplicates and exports. Job discovery starts with saved links and authorized feeds. Measure stage conversion and response deadlines |
| Interview and résumés | P1 | Track rounds, schedules, prep lists, questions, feedback and linked application material. Add résumé versions and private documents. Validate that download links expire and require ownership before issuance |
| Goals, productivity and calendar | P2 | Add skills with practice evidence, resources, habits, focus sessions, daily goals, study availability, a unified calendar, contest participation and weekly/monthly reports |
| AI search and assistant | P2 after auth and data | Implement source consent, retrieval, citations, read-only assistant, usage controls and evaluation. Then add hints, documented recommendations, study-plan drafts, mock interviews, career intelligence and optional reports |
| Profiles and achievements | P2 after privacy | Allow explicit publish preview, project showcase, activity proof, privacy controls, original share cards and opt-in achievements. Verify projected public fields independently of private schemas |
| Admin and operations | P2 before public scale | Add role-specific moderation, report handling, job and provider health, flags, usage and cost dashboards, privileged action audit trails and restricted access to private data |
| Public launch | Release | Finish landing, features, FAQ, documentation, about and contact. Review privacy and terms for the actual service. Gate SEO pages and public indexing on publishing status. Verify accessibility, recovery, deployment and operational ownership |

### Personas and scenarios

| Persona | First success | Return reason |
| --- | --- | --- |
| Student preparing for placements | Import a personal list and log the first solve | See review priorities and what remains in a study plan |
| Active job seeker | Add a role and set a follow-up | Prepare for the next round and track changes across companies |
| Practising developer | Keep a tagged solution or note | Retrieve a technique later and optionally show public proof of work |

Competitive design targets include Codolio's personal practice workspace, LeetCode's structured study, Teal's explicit application handoffs, developer tools' keyboard-first navigation, and knowledge workspaces' linked notes. DevTrack connects the active interview to the practice record, saved notes and next scheduled task. Use a compact navigation rail, readable typography, content-specific hierarchy, rem-based spacing, semantic light and dark tokens, and responsive layouts. Add a command palette and accessibility-equivalent charts. Treat motion, collapsible navigation and widgets as enhancements after core actions work. Sample data lives solely in the labeled demo.

## Architecture and contracts

### Selected stack

Keep Node 22, Express, Mongoose and MongoDB with a same-origin frontend for the first slices. This allows additive schema changes and an affordable local setup. Use feature modules for auth, practice, careers, reminders, search and the assistant. Serve public routes and assets from the same container initially. Prefer browser modules and native forms while the surface is small. Evaluate React with strict TypeScript when routing, complex shared tables or simultaneous feature teams require it. Choose Next.js if server-rendered profiles and public SEO justify a framework. Adopt schema-based validation and OpenAPI once endpoint versions are introduced. Keep one deployable codebase and a worker entry point.

PostgreSQL with pgvector is a credible alternative if complex joins and consistency across career and learning forecasts dominate. Preserve MongoDB now to avoid a speculative identity and data cutover. Use an outbox with unique job keys and lease claiming before introducing Redis and BullMQ. Use private S3-compatible object storage only for uploads. Benchmark provider latency and data residency before choosing a host. A container host with separate web and worker process types fits this stack. Vercel can serve a later public frontend while a container worker handles longer jobs.

```mermaid
flowchart LR
    Browser --> Web[Static UI and Express API]
    Web --> Modules[Auth, practice, career, search]
    Modules --> Mongo[(MongoDB)]
    Modules --> Outbox[(Job outbox)]
    Outbox --> Worker
    Worker --> Providers[Approved platform and mail APIs]
    Worker --> Store[(Private object storage)]
    Modules --> Assistant[Read-only AI provider boundary]
```

### Data relationships and migrations

| Domain | Entities and keys | Important constraints |
| --- | --- | --- |
| Accounts | User, Identity, Session, Profile, Preferences, Role, AuditEvent | Unique normalized email and provider subject. Expire sessions by TTL and verify expiration at read time. Unique public slug |
| Practice | CanonicalProblem, PlatformProblem, UserProblem, Attempt, Solution, Snippet, RevisionSchedule, RevisionEvent, Topic, Tag | Owner plus canonical problem is unique when mapping is reliable. Preserve raw IDs and provenance. Index owner plus review date. Keep attempts and reviews idempotent |
| Learning | Roadmap, Section, RoadmapProblem, Enrollment, Note, NoteFolder, NoteVersion, SkillEvidence, Goal, Habit, FocusSession | Reference one canonical problem across roadmaps. Owner-scope past note versions, goals and evidence |
| Career | Company, Application, StageEvent, Interview, Contact, JobDescription, ResumeVersion, Document | Owner plus updated date for list queries, owner plus follow-up date for the queue. User-owned company metadata stays private |
| Connections and scheduling | Connection, SyncJob, SyncLog, PlatformSnapshot, Contest, CalendarEvent, Notification | Provider account identity unique per owner and provider. Store successful sync and partial errors. Deduplicate reminders by event, version and channel |
| AI and reporting | KnowledgeSource, Chunk, UsageEvent, Conversation, Message, ActivityEvent, DailyRollup | Owner and source revision on every chunk. Reauthorize citations. Minimize logs, expire configured retention classes, track per-model costs |

```mermaid
erDiagram
    USER ||--o{ SESSION : owns
    USER ||--o{ USER_PROBLEM : tracks
    CANONICAL_PROBLEM ||--o{ USER_PROBLEM : identifies
    CANONICAL_PROBLEM ||--o{ ROADMAP_PROBLEM : appears_in
    ROADMAP ||--o{ ROADMAP_PROBLEM : includes
    USER_PROBLEM ||--o{ ATTEMPT : records
    USER_PROBLEM ||--o{ REVISION_EVENT : schedules
    USER ||--o{ APPLICATION : tracks
    APPLICATION ||--o{ STAGE_EVENT : moves
    APPLICATION ||--o{ INTERVIEW : schedules
    USER ||--o{ KNOWLEDGE_SOURCE : selects
    KNOWLEDGE_SOURCE ||--o{ CHUNK : indexes
```

Migration steps are backup and restore rehearsal, duplicate and missing-field inventory, dual-read support, additive backfill with counts and checkpoints, validation on a staging clone, then new constraints. Keep legacy IDs accepted until clients switch. Preserve single-user ownership on each operation. Cascade account deletion into dependent collections, object storage, indexed chunks and pending deliveries. Store the minimum audit data needed to verify deletion. Future migration scripts require explicit environment targeting, a dry run and restart-safe checkpoints.

### Endpoint inventory

| Prefix under /api/v1 | Verbs and purpose |
| --- | --- |
| auth, me, sessions | Register, verify, log in, start/finish OAuth, request/complete reset, revoke session, get preferences, export or delete account |
| problems, attempts, solutions, notes, search | Create, query, edit or remove owned content, add immutable events and search by owner and visibility |
| roadmaps, revisions, goals, skills | Enroll, inspect progress, grade with idempotency key, set targets and attach evidence |
| applications, companies, interviews, documents | CRUD, transition state, watch timeline and manage signed file uploads/downloads |
| connections, sync, contests | Connect, validate, request sync, fetch snapshot and freshness, view contest calendar |
| analytics, calendars, reports, notifications | Query bounded date windows, manage preferences, get exports, mark notification read |
| assistant, knowledge, usage | Search preview, ask, review citations, manage consent and see quota use |
| admin, health, ready | Scoped operations and readiness without private record bodies |

Use stable resource IDs, ISO UTC timestamps, local YYYY-MM-DD deadlines, max page sizes and cursor-based sorting. Use error envelopes with status, stable code, field errors and request ID. Return cross-user resource lookups as absent. Mark tracker responses private. Publish API and migration docs with contracts when the versioned routes start.

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Auth API
    participant I as Identity provider
    participant D as Session store
    B->>A: Start email or federated login
    opt Federated login
        A->>I: Verify provider result and stable identity
    end
    A->>D: Create revocable session
    A-->>B: Secure HttpOnly cookie
    B->>A: Request owned resource
    A->>D: Verify expiry and ownership context
    A-->>B: Private response
```

### Workflows, aggregation and caching

```mermaid
flowchart LR
    Saved --> Applied --> Assessment --> Interview --> Offer
    Applied --> Closed
    Assessment --> Closed
    Interview --> Closed
    Offer --> Accepted
    Offer --> Closed
    Interview --> NextRound[Schedule another round]
```

```mermaid
flowchart LR
    Input[Manual sync, schedule or import] --> Queue[(Dedupe key and lease)]
    Queue --> Adapter[Provider adapter with timeout and quota]
    Adapter --> Normalize[Normalize and upsert by provenance key]
    Normalize --> Snapshot[Publish last good snapshot]
    Adapter --> Retry[Backoff, retry cap, failed-job log]
    Retry --> Queue
    Snapshot --> Metrics[Refresh owner aggregate]
```

```mermaid
flowchart LR
    Source[Solve, review, stage or provider event] --> Events[(Versioned activity events)]
    Events --> Projection[Daily per-owner rollups]
    Projection --> Metrics[Dashboard and reports]
    Events --> Rebuild[Backfill and reconciliation]
    Rebuild --> Projection
```

Cache external public snapshots with TTL and provider version/ETag where supported. Maintain separate private cache keys per owner, time range, filters and metric version. Invalidate on writes or successfully published snapshots, and return explicit freshness on stale data. Derive unique solves from canonical matches only. Count practice activity by solve event day in the selected timezone. Report funnel conversions by first entry to the denominator stage within the same cohort. Use event-based metrics for historical accuracy once events ship. Current dashboard counts describe current records.

Grade revision with deterministic intervals and a history. Evaluate an established FSRS implementation once enough review events exist to compare behavior. Rank recommended problems from due date, confidence, prerequisites, time budget, target topics and difficulty. Explain the highest contributing factors and remove mastered or completed entries where the user requests that behavior. Add model-generated hints with a ladder from concept to next step, bounded to provided or licensed content.

```mermaid
flowchart LR
    OptIn[User-selected private source] --> Ingest[Versioned ingest queue]
    Ingest --> Chunks[(Owner-scoped text and embeddings)]
    Question --> Search[Lexical and vector retrieval with owner filter]
    Chunks --> Search
    Search --> Check[Reauthorize current revisions]
    Check --> Model[Bounded synthesis request]
    Model --> Verify[Validate citation IDs and output]
    Verify --> Result[Answer with owned source links]
```

### Security, deployment and cost

- Current risks include browser bearer tokens, linking Google by email, lack of login throttling and reset, primitive record IDs, open-ended list queries, and placeholder login and policy links. Introduce stable identity linking, scoped cookies with CSRF protection and session revocation, validate every input, inspect dependency audit findings and document affected paths, and add security headers with a restrictive policy. Test authorization through paired users. Sign webhook verification and allowlist approved provider targets before adding integrations.
- Store account documents under opaque owner-bound keys. Put uploads in quarantine with media, size and file signature checks, and run scanning before publication or parsing. Issue short-lived signed access only after a fresh entitlement check. Protect logs, redact traces and secure backups. Establish export, retention and deletion policy before beta.
- Run one Docker web container and one worker entry point in staging when jobs are active, with different databases, provider credentials and buckets per environment. CI runs install from lockfile, static checks, real MongoDB integration tests and browser smoke tests, then builds an immutable image. Staging verifies migrations and rollback before promoting the same image. Monitor readiness, request latency, error budgets, DB saturation, queue age, failed deliveries and AI usage. Keep a reversible feature flag and versioned migration for each rollout.
- Active config is PORT, MONGODB_URI, JWT_SECRET, JWT_EXPIRES_IN, GOOGLE_CLIENT_ID and CORS_ORIGINS. Planned config includes APP_ORIGIN, SESSION_TTL, TRUST_PROXY, MAIL_FROM, MAIL_API_KEY, storage bucket/region/endpoint credentials, integration client IDs/secrets, AI_ENABLED, AI_API_KEY, AI_MODEL, AI_EMBEDDING_MODEL, usage caps and telemetry destination. Use a secret store for deployed credentials and validate environment requirements for enabled features.
- Local and CI use local MongoDB and fixture adapters at zero paid service cost. Budget roughly USD 25–70/month for a low-traffic beta, including a small web process, an optional worker and modest storage, mail and monitoring. This is a planning allowance. A MongoDB Atlas Flex cluster is typically USD 8–30/month per its usage tiers. [Atlas Flex cost guide](https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/)
- Example AI workload is 1,000 requests/month at 2,000 input and 500 output tokens each, plus 1M embedding tokens. Multiply 2M input and 0.5M output by the selected model's respective per-million prices. One million text-embedding-3-small tokens adds USD 0.02 at the published rate. Record request cost separately from infrastructure and confirm allowances before deployment. [OpenAI API pricing](https://developers.openai.com/api/docs/pricing)
- Principal risks are provider access changes, duplicate event ingestion, timezones, cross-account leakage, and scope growth. Mitigate with manual imports and provenance, idempotency and replay tests, explicit calendar dates, two-account tests, and delivery gates. Diagnose queue age, duplicate keys, stale snapshots, DB health and provider errors using request IDs and aggregate counters.

## Verification and resume

Every slice needs a real UI or API entry point, field validation, ownership, normal and failure states, responsive and keyboard checks, tests for changed behavior, and documentation. Add automated unit tests for calculations, adapter retries and revision intervals. Add integration tests for authorization, migrations, sync, import, export and uploads. Add browser tests for sign-up, tracker workflow, roadmaps, notifications and publishing. Evaluate private retrieval separately before enabling generation. Public release also requires representative load measurements, a reviewed release configuration and a rehearsed restore.

- [x] Confirm origin already targets the requested repository, fetch remote refs and compare local and remote HEAD.
- [x] Save first product and engineering plan before implementation. Expand the plan against the detailed specification after it was supplied.
- [x] Finish first workspace slice, including persisted fields, curated sample data, filters, dashboard, forms and error handling.
- [x] Run live MongoDB tests, browser smoke and responsive checks. Record results below.
- [ ] Next foundation tasks after verification: modularize app startup, introduce readiness and validation, add a CI service database and design a staged session migration.

### First implementation slice

- [x] Build the responsive Overview, Practice and Applications views with accessible surface tokens, system-aware light/dark appearance, a working demo, and a keyboard command/search dialog.
- [x] Extend the existing MongoDB documents in place with practice status, solve timestamp, tags, links and notes, review dates, extra application stages and follow-up dates. Existing practice records default to solved and use their creation date for the activity chart.
- [x] Use owned MongoDB IDs for new browser edits and accept numeric IDs from earlier clients. MongoDB required no collection rewrite or backfill for this slice.
- [x] Replace prompt-based editing with dialogs and persistent errors. Preserve form inputs after server validation fails. Keep sample records in a separate browser store and use same-origin requests for the account workspace.
- [x] Confirm the original server can register an account, sign in and store a record. Confirm the updated server can use that session and read the pre-existing document.
- [x] Verify the real HTTP API with two synthetic accounts, both tracker lifecycles, legacy numeric IDs, request validation, and cross-account reads, updates and deletes.
- [x] Refresh the lockfile, remove unused Axios and use Node watch mode in place of Nodemon. The final npm audit reports zero known vulnerabilities.
- [x] Add GitHub Actions checks with a MongoDB service for syntax, dependency advisories and the persistence integration test. The workflow is present locally and awaits its first GitHub run.

### Next implementation tasks

1. Separate server configuration, app creation and startup. Move auth and tracker routes into modules, unify validation and add graceful shutdown while preserving existing endpoints.
2. Define legacy token retirement and a revocable session model, then implement regression tests for cookies, CSRF, password reset, login throttling, OAuth identity and account export. Exercise Google sign-in on a configured staging origin.
3. Add owner-scoped indexes and stable pagination. Record solve, review and stage events so historical analytics remain accurate across updates. Introduce a deterministic revision queue and application timeline using these events.
4. Build approved provider adapters behind a sync job and measure individual connector feasibility. GitHub is configured as a repository remote only. The app has no coding-platform synchronization yet.
5. Add private server-side search and source consent. Use search to prove isolation, then implement citations, usage caps, the provider adapter and the retrieval evaluation fixture before enabling AI. No AI provider or paid infrastructure has been configured.
6. Refresh the public landing and account surfaces after security and profile routes are ready. Add full staging, accessibility and performance verification before public registration.

### Browser verification

Headless Edge verified the public demo entry point, demo persistence on reload, practice create/edit/delete, application create, dashboard totals and activity range, filters and note search, Ctrl+K, dialog focus return, theme switching, signed-in application persistence, recovery after a simulated failed request, and sign-out. Desktop was checked at 1440 px and touch layouts at 390 px and 320 px. Screenshots were reviewed on desktop and mobile. Hosted CI, Google OAuth, screen-reader review and measured production performance are pending.

### Taste Skill design pass

Added the upstream design and copywriting skills under skills/ and linked them in AGENTS.md. Simplified the homepage, the account forms and dashboard copy, and reused the workspace fonts and surface colors across all four pages. Edge smoke tests passed at 320, 390 and 1440 pixels, including opening the demo from the homepage, showing and hiding a password, and retaining the theme across pages. This pass did not repeat live account or Google sign-in verification.

## Redesign proposal — takeUforward reference

### What to borrow

The takeUforward homepage makes interview preparation the product story. It walks through choosing goals, turning them into a schedule, doing a daily session, and seeing weekly progress. The working examples explain how the product fits into a routine. DevTrack should tell the same kind of story through its own action queue, practice log and application pipeline. [takeUforward homepage](https://takeuforward.org/)

The A2Z sheet puts progress beside the work. Its top summary shows solved counts, then each topic has its own denominator and completion count. The grouped navigation makes it clear where to find the next task. Use that hierarchy for DevTrack topic groups and review lists. Keep the layouts, copy and illustrations original. [A2Z DSA sheet](https://takeuforward.org/prep-hub/strivers-a2z-dsa-sheet) · [Official sheet preview](https://static.takeuforward.org/content/sheet.png)

### What to change in DevTrack

The green repeats across navigation, selected states, chart bars, buttons, icons and summary surfaces. The landing page shows links where it could show the product, and the dashboard gives counts more prominence than next actions. Change the color system and put an actionable preparation queue at the center of the layout.

| Element | Proposed design |
| --- | --- |
| Dark foundation | Canvas #101113, navigation #131518, surface #191B1F, raised surface #202329, border #353942, primary text #F2F4F7, secondary text #AFB5C0 |
| Accent | Warm orange #FF9254 for the main action, active selection and selected chart series. Use dark lettering on filled orange. Avoid orange panels and accent gradients |
| Light theme | Canvas #F7F8FA, surface #FFFFFF, ink #1B1D23, muted text #555D69, border #D9DDE4. Use a deeper burnt orange for text or selectable controls requiring contrast |
| Semantic colors | Give completed, upcoming, and overdue distinct text labels. Reserve muted status tints for chips and dots. Use hue only as a supplemental cue |
| Typography | Keep the bundled Public Sans during the first pass. Use 30–36 px for dashboard headings, 18–20 px for sections, and 14–15 px for controls and rows. Reserve large type for the public headline |
| Layout | Use an 8 px spacing rhythm, 44–48 px comfortable interactive rows, moderate rounding, thin dividers, and limited elevations. Use a 224 px rail on desktop and direct navigation on mobile |

### Screen plans

1. **Homepage.** Lead with coding practice and interview preparation. Make Try the demo the primary CTA. Replace the generic directory panel with a product view showing a real demo task and progress. Below it, explain the preparation loop through linked practice, revision and application examples. Show real controls and use the existing demo storage. Keep course planning and AI claims off the page until those features ship.
2. **Overview.** Put Today at the top of the content area. List due reviews and follow-ups by urgency, with a next action in each row. Show overdue, today and upcoming as labeled scopes. Place a practice-progress strip alongside the queue on desktop and below it on mobile. Move the chart below these daily decisions. Keep application-stage counts compact and linked to their filtered view.
3. **Practice.** Replace the flat log with a searchable list that can group records by tag or platform. Show solved versus total at the group level and keep difficulty, status and due date visible. Expose a direct review/edit action. Keep a flat view for users with their own tags. Add original study sheets in a separate milestone with licensed links and shared progress across collections.
4. **Applications.** Put stage counts beside the stage filters. Prioritize company, role and next follow-up in each row. Keep chronological follow-up sorting and mobile-friendly edit controls. A board and interview timeline follow after stage history and date semantics are implemented.
5. **Sign in and registration.** Match the new navigation and surface tokens. Use one form at a readable width, keep email and Google sign-in where configured, show actionable errors beside the form, and confirm keyboard focus behavior.
6. **Future planning and AI.** A study planner can ask for a target role and weekly availability, then turn owned practice items into a schedule. AI hints can appear within the selected problem or interview after source permissions and citations ship. Leave current navigation limited to working destinations.

### Delivery order

- [x] **First pass — visual reset.** Extract common light/dark tokens used by both frontend/site.css and frontend/workspace.css. Replace decorative green across buttons, rail, focus, chart and empty states. Capture desktop and mobile references before implementing screen layouts.
- [x] **Second pass — overview and landing.** Reorder the overview around Today and wire the public product view to real demo records. Implement empty, loading and retry states before styling the populated view.
- [x] **Third pass — tracker density.** Introduce grouped practice, counted application filters and next-action sorting using existing fields. Define how multi-tag records count and label grouped totals to prevent double counting. Preserve search, CRUD, deep links, theme persistence and keyboard controls.
- [ ] **Fourth pass — workflow expansion.** Add original roadmaps after canonical problem identity and review history. Add timeline and board after stage events. Keep this milestone independent of the restyle.
- [ ] **Acceptance.** Compare screenshots at 320, 390, 768, 1024 and 1440 px in light and dark. Verify no horizontal page scrolling, readable status labels, visible keyboard focus, responsive tables, 4.5:1 contrast for normal text, and reduced-motion behavior. Walk homepage → demo → review/edit → application follow-up, then repeat core actions on a signed-in account and confirm counts reconcile with filtered records.

### Redesign implementation and verification

The charcoal theme is the default across the homepage, accounts and workspace. The appearance switch still saves the user's selection. The homepage's sample queue and progress come from the same fixture as the interactive demo. The dashboard provides date scopes, grouped practice counts, and application stage filters with follow-up sorting. No database migration was needed for the redesign.

Headless Edge verified six views at 320, 390, 768, 1024 and 1440 pixels in both themes, with no page-width overflow. The browser flow covered the homepage demo link, date scopes, group and stage filters, and keyboard focus return after an edit. With disposable MongoDB, registration, email sign-in, application creation and persistence after reload passed. Full accessibility auditing and the separate roadmap, revision engine and application timeline milestone remain open.

### Homepage, motion and tracker follow-up

- [x] Remove the orange top border on the agenda and the orange side stripe in navigation. Use neutral outlines and selected surfaces, with orange reserved for filled primary controls, text and progress.
- [x] Expand the homepage with an interactive sample workspace, a review and follow-up walkthrough, a description of saved data and useful answers about the demo and accounts. Each section should explain or demonstrate a distinct task.
- [x] Add staged hero and sample entry, scroll reveals, tab transitions, animated progress, feedback on controls, dialog entry and confirmation motion. Keep neutral states readable without animation and respect reduced-motion preferences.
- [x] Add quick actions to the existing agenda. After a review, choose a new date one, three or seven days from today. After a follow-up, clear the current reminder with confirmation. Both actions use the existing entry fields and update the visible queue after the save.
- [x] Add per-tracker CSV exports for the active filter results. Export one row per record regardless of grouping. Include the visible filter scope, preserve text and multiline notes, and protect formula-like values when opened in a spreadsheet.
- [x] Verify the live demo, both themes, narrow screens, reduced motion, agenda saves and persistence, and exported CSV. Record results and any open limitations below.

Edge verified the sample-view switch, FAQ, neutral agenda and selected navigation edges, saved review dates and cleared follow-ups, and CSV downloads from both filtered trackers. A problem under two tags exported once. The CSV preserved quoted and multiline notes and protected a formula-like cell. Both themes fit at 320, 390, 768 and 1440 pixels. Reduced motion disabled the hero and progress animations. An account-backed review date persisted in disposable MongoDB. Review shortcuts update the next date using the existing record and do not add review history.

## Key-free interview preparation milestone

- [x] Add application rounds with dates, job descriptions, notes, checklists and references to owned practice problems. Show incomplete preparation for upcoming interviews in Today and expose the application history beside the editor.
- [x] Record recall results and schedule the next review using deterministic intervals. Retain dated review history and summarize it alongside upcoming deadlines in a seven-day report.
- [x] Add private study sheets that reference existing problem IDs. Read completion directly from the current problem state so sheets stay in sync.
- [x] Add CSV upload and paste, column mapping, row previews, duplicate detection and confirmed import. Keep rejected rows visible and support retry after partial failure.
- [x] Build a local, key-free prep assistant. Search owned notes, job descriptions and round context, prioritize reviews and weak recall, and link each recommendation to its source. Add a report and use the same source links. Keep generation and paid-provider connections out of this release.
- [x] Add directional view transitions, list and checklist feedback, animated progress, and dialog motion. Preserve keyboard focus and respect reduced motion.
- [x] Verify synthetic signed-in and demo workflows, linked-record isolation, date calculations, import retry, responsive layouts and reduced motion. Record limitations and results.

The assistant uses deterministic retrieval and ranking over account-scoped records already loaded into the browser. It matches topics, interview names and weekdays, and explains each recommendation with links to the records used. It has no model, external data transfer or API costs. Report independent recall comes from explicit review ratings. Rounds and the last 500 timeline events are embedded in each application, and the last 500 review events are embedded in each problem. Study sheets are separate owned records. These changes are additive and require no data rewrite. The demo uses sample prep data for new browser stores.

CSV uses comma-delimited text with a header, up to 500 data rows per import. Duplicate matching uses normalized problem and platform or company and role. Import is incremental, and re-preview skips rows already saved before an interruption. Duplicate checks are refreshed against the server before import and are not a global uniqueness constraint.

Verified the three backend tests with a disposable MongoDB instance, including cross-account links, stale edits, recall scheduling and persisted history. Headless Edge verified round creation, Today checklist reminders, source navigation, ratings, sheet progress, report, assistant, CSV mapping and retry after partial failure, and the provided Dev contact link targets. Checked demo widths at 320, 390, 768 and 1440 pixels and reduced-motion behavior. Screenshots were reviewed for the prep assistant. Live Google sign-in and a full screen-reader audit were outside this pass.

## Blink 2.0

See [BLINK_PLAN.md](BLINK_PLAN.md) for the local-first retrieval, LangGraph and optional on-device inference plan. This supersedes Milestone 4's hosted-provider assumption. Standard mode remains available without model downloads. Semantic and generative modes require explicit consent and independent verification.

Recent Blink work adds source freshness checks, cross-tab invalidation, cache clearing on edits, and a preview-and-confirm retrospective for past interviews. Browser checks covered cross-tab demo deletion, simulated signed-in change notifications and saving retrospective notes in demo mode. The full suite passed 15 checks with disposable MongoDB and an optional local browser before the retrospective addition; the retrospective browser check and backend syntax check also passed afterward. Signed-in retrospective persistence, mobile verification, broader model safety checks and the retrieval-quality target remain open. No release gate is marked complete by these checks.

Follow-up: a signed-in browser test against disposable MongoDB verified saving a retrospective with a selected task, preserving prior notes, and rejecting a stale edit. A demo flow also passed at 390 px; visual mobile auditing remains open. The broader model safety checks and retrieval-quality target remain open.

CI now builds Blink workers and configures the optional browser tests alongside its MongoDB service. A clean `npm ci` in a disposable copy succeeded and `npm audit --audit-level=high` reported zero vulnerabilities locally. The revised hosted workflow has not yet run, so CI verification remains open until its actual result is available.

The workspace sidebar now offers a JSON export of practice, applications and study sheets. Signed-in exports request the current owner-scoped lists; demo exports are labeled and read from the demo store. Browser tests with disposable MongoDB verified that another account's problem and the authentication token were excluded. All 16 tests passed with the database and browser configured. The export excludes account profile details, is not an atomic cross-collection snapshot, and cannot yet be re-imported. Account deletion and the full export release gate remain open.

The server now stops accepting connections and disconnects MongoDB on termination, with a ten-second deadline. The full 17-test suite passed with a disposable database and browser. The Windows shutdown test invoked the signal handler through a child-process message because Windows does not provide POSIX signal behavior; the actual SIGTERM path is exercised by the CI test on Linux and remains unverified until that workflow runs. Startup failure behavior, structured logging and monitoring remain open.

An initial MongoDB connection failure now initiates shutdown and exits with a nonzero status; a local test against an unavailable port passed. This does not yet cover every later database-disconnect or restart scenario. Structured logging, monitoring and deployed recovery checks remain open.

The retrospective browser regression now checks page overflow at 320, 390, 768 and 1440 px; it passed locally. This automated dimension check does not replace visual review or a screen-reader audit.

Workspace JSON exports now include the authenticated account's name, email, provider and timestamps from an allowlisted profile endpoint, without password hashes or tokens. Browser and API tests checked account isolation and passed in a full 18-test run with disposable MongoDB. Export is still not an atomic snapshot; re-import, account deletion and complete data lifecycle controls remain open.

Calendar export now creates a user-initiated `.ics` snapshot of dated reviews, open follow-ups and interview rounds as all-day events, with stable IDs and escaped, folded text. Unit tests cover dates, injection-shaped text, UTF-8 folding and missing IDs; a demo browser test verified download. It is not live sync or a reminder service, and imported calendars may expose event titles. Signed-in isolation and end-to-end calendar app compatibility still require verification.

Follow-up: the signed-in browser test verified that a calendar download contains the owner's dated review and excludes another account's problem. All 20 tests passed with a disposable database and browser. Compatibility with external calendar applications remains unverified.

Numeric legacy IDs for problems and applications are now resolved within the signed-in account before update or deletion. If more than one owned record shares a legacy ID, the request returns 409 and requires the stable MongoDB ID; a single legacy match remains supported. Disposable-database tests covered duplicate IDs, stable-ID deletion and another account with the same numeric ID. Existing IDs and records were not migrated, and uniqueness constraints and a full legacy-data migration remain open.

The current browser sends a record version when editing problems or applications. The server rejects stale versions with 409 and validates the supplied version; older clients that do not send a version remain compatible. Mongoose optimistic concurrency still protects overlapping writes after the server reads a record. The full 21-test suite passed with disposable MongoDB and browser checks. Version checks are not yet mandatory for legacy clients and do not cover study sheets or cross-record transactions.

Study-sheet edits now also use an atomic owner-scoped version check when made by the current browser. Updates from older clients still work and advance the version, allowing newer clients to detect those edits. Existing sheets without a version are treated as version zero without a data migration. The full 21-test suite passed with disposable MongoDB and browser checks; version checks remain optional for legacy clients, and linked-problem validation and sheet updates are not an atomic cross-record transaction.

A follow-up disposable-database test removed the version field from a synthetic sheet and confirmed it can still be edited with version zero. Tests also confirmed a legacy-client edit advances the version and makes an earlier guarded edit fail.

The current browser also sends record versions with confirmed deletes of problems, applications and sheets. The server checks the version atomically with the owner-scoped delete and returns 409 if the record changed; older clients can still delete without a version. The full 21-test suite passed with disposable MongoDB and browser checks, including stale-delete rejection. Legacy clients are still unguarded until an API migration makes versions mandatory.

Blink's synthetic negative evaluation now includes 50 unrelated questions, including software topics. Seven produced a similarity above the current 0.35 threshold; 19 did so at 0.20. Semantic search is labeled approximate in the interface and documentation. These results leave the AI relevance and recall release gate open; see [BLINK_PLAN.md](BLINK_PLAN.md) for the fixture and limits of the measurement.

A reproducible synthetic read benchmark is available at `backend/benchmark-reads.js`. It requires loopback API and MongoDB addresses, a database named `devtrack_benchmark_*`, and `DEVTRACK_ALLOW_BENCHMARK=1`; it creates and removes its own synthetic account and records. On the local Ryzen 5 5600H system, 20 sequential warm requests including JSON parsing measured p95 12.7 ms for 100 records, 33.1 ms for 1,000 and 190.8 ms for 5,000. This is not a concurrent, representative staging load test and does not close the performance release gate. A unit test checks the benchmark's local/dedicated-database guard.

Registration and sign-in now have separate per-IP request limits using an in-memory store. Counters reset on restart and are not shared across instances. `TRUST_PROXY_HOPS` defaults to zero and must only be configured for a verified, inaccessible-directly proxy topology. This is a first layer, not a substitute for distributed gateway limits, revocable sessions, recovery, or staging verification.

The limiter's 429 response and retry header passed an isolated HTTP test. The full 23-test suite passed with disposable MongoDB and a local browser, and a clean isolated `npm ci` reported zero vulnerabilities. Proxy behavior and limits must still be verified in the actual deployment topology.

Owner-scoped `/api/v1/practice`, `/api/v1/applications` and `/api/v1/sheets` now offer stable-ID cursor pages of up to 100 records, with non-unique owner/ID indexes. Existing endpoints retain their array responses. A disposable-database test covered cursors, invalid inputs and account isolation; all 24 tests passed with the browser configured. In a separate local run with five concurrent readers and 20 samples, 5,000-record full-list p95 was 612 ms while the first 100-record page measured 13 ms. The dashboard still loads full lists, and this small single-account local benchmark does not close the staging performance gate. Pagination is not a frozen snapshot under concurrent changes.

A signed-in browser test also confirmed that a problem edit rejected because of a concurrent change leaves the user's unsaved notes in the editor. The test runs against a disposable database.

The Express server now sends basic MIME-sniffing, framing, referrer and device-permission headers. The full 24-test suite passed against disposable MongoDB and a browser, including header assertions. A complete Content Security Policy, Google sign-in compatibility in the deployed environment, and equivalent headers for separately hosted static files still need verification.

A separate disposable-server integration test verified that password and Google sign-in share the configured in-process request budget and return 429 with a retry header after that budget is exhausted. This does not establish distributed or proxy-aware protection in production.

The repository now selects Node 22 through `.nvmrc`, CI reads that file, and the backend manifest declares Node 22 or newer. An isolated clean install using the updated lockfile passed. Deployment images and runtime patch-version policy still need to be defined for staging and production.

The weekly report compares saved recall ratings for the current and previous seven-day periods and links to records reviewed in the earlier period. The UI identifies these as rating counts rather than unique problems and notes that older history may be incomplete. A boundary-focused unit test and a 390 px demo browser check passed. This does not supply missing historical solve or application events.

Applications now have a list/board switch. The board groups the filtered records by stage and uses the existing accessible editor to change stages; it does not offer drag-and-drop. A 390 px demo browser test switched to the board, changed a stage, checked the updated count and detected no page-width overflow. Signed-in board testing, visual review at other widths and a screen-reader audit remain open.

Follow-up: a signed-in browser test against disposable MongoDB verified that moving an application through the board editor persists the new stage and records a timeline event. Visual review at other widths and a screen-reader audit remain open.

Unknown accounts and accounts without a local password now perform a dummy bcrypt comparison before receiving the same invalid-credentials response as an incorrect password. A disposable-database test verified response equivalence and successful sign-in, and all 26 tests passed with a local browser. This reduces one timing discrepancy but does not establish constant-time authentication or eliminate account enumeration elsewhere.

Successful sign-ins are now excluded from the failed-attempt budget; an isolated HTTP test verifies that successes do not consume the budget and repeated failures still receive 429. The process-local and proxy limitations above remain.

Password sign-in and Google sign-in now create revocable server sessions stored as hashed tokens in MongoDB, delivered in a secure, HTTP-only, SameSite=Lax cookie alongside a readable CSRF cookie. Same-origin browser writes require the CSRF header; legacy bearer tokens remain accepted for the separately hosted static frontend and older API clients. The account page at `account.html` lists and revokes sessions, supports signing out everywhere (which also advances a token version that invalidates legacy bearer tokens), exports the workspace, links or unlinks Google only by matching a verified Google subject/email, and deletes the account with cascading removal after password or confirmation-phrase checks. New `recovery.html` and `verify.html` pages exercise single-use password reset and email verification tokens; delivery is optional and feature-flagged through an HTTP mail endpoint or the non-production file outbox. Unknown recovery requests return the same message as known ones.

Six new API tests and two browser tests cover cookie attributes, CSRF rejection, per-session revocation and logout-all across credentials, expiry, single-use verification and recovery tokens, credentials revoked after reset, Google-link guard behavior, owner-scoped export, account deletion cascade, and browser sign-in, export, recovery and deletion at 320–1440 px. The full 36-test suite passed against a disposable MongoDB database and local Chrome with synthetic accounts. Hosted CI, live Google OAuth, real email delivery, distributed gateway limits, and screen-reader review remain open; local tests use explicit non-production hooks to return tokens and relax per-IP test budgets.

Blink's LangGraph worker now runs a bounded workflow: input validation, structured classification, deterministic metrics, lexical retrieval, optional semantic fusion with deduplication and the 0.35 cutoff, evidence assessment, at most one deterministic rewrite, bounded context preparation (five sources, 500 characters each) and a fenced generation request. The UI routes semantic fusion and generation prompt construction through the same shared workflow helpers, validates excerpt citations against the bounded sources, and keeps standard-search fallback when graph, embedding or generation workers fail. Node tests and a real bundled-worker browser test cover structured, lexical, semantic, empty-evidence, invalid-input, prompt-injection fence escaping, citation rejection and model/graph failure paths. The 46-test suite passed with disposable MongoDB and Chrome. Offline model loading now supports `BLINK_MODEL_PATH` and the existing revision cache: the paraphrase fixture reproduced lexical 14/50, semantic 43/50, hybrid 29/50 and 7/50 unrelated queries above 0.35; a separate 50-pair/50-negative holdout set measured lexical 44/50, semantic 47/50, hybrid 45/50 and 4/1/0 unrelated queries at 0.20/0.25/0.30+. Both sets remain synthetic, and the release gate stays open because the paraphrase hybrid recall and false positives are below target. A warm browser benchmark on the local Ryzen 5 5600H/Edge 159 measured graph worker requests including cloning at 4.5/10/40.5 ms median for 100/1,000/5,000 synthetic records; this is not a full UI or model-latency measurement.

The dashboard, calendar export, Blink source-freshness checks, retrospective/task saves and import duplicate checks now read records through the cursor-paginated `/api/v1/{practice,applications,sheets}` endpoints at 100 records per page. The shared client loader validates page shapes, stable IDs, duplicate records and repeating cursors, and stops after 200 pages. A signed-in browser test created 101 problems, three applications and two sheets, loaded the dashboard, asserted two `/api/v1/practice` requests (`limit=100` then a cursor) with no legacy full-list GET, and checked all records in the UI. Another browser test verified that a malformed page shows an error and keeps the reload action available. The full 48-test suite passed with disposable MongoDB and Chrome. Legacy list routes remain for older clients and writes stay on the existing routes with optional version checks; cross-record transactions, atomic JSON export, JSON re-import and the wider versioned API contract remain open.

Every Express response now carries `X-Request-Id` (valid client IDs are reused, otherwise a generated UUID) and one structured JSON access log line with method, path without query string, status, duration and request ID; headers, bodies, emails and notes are excluded. Error responses include `requestId`, with stable `code` values for `NOT_FOUND`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE` and `INTERNAL_ERROR`, and unhandled errors log only the error class name. Unit and integration tests cover safe ID handling, response headers, error bodies, malformed JSON, 404s and log redaction. The full 50-test suite passed with disposable MongoDB and Chrome.

Local backup and restore tooling now writes Extended JSON lines per collection with a completion manifest written last, and restore validates every file against manifest counts before changing a target database, requires an exact `--confirm-database` match and refuses non-empty collections unless `--replace` is passed. An automated drill backed up synthetics with ObjectId, Date and numeric types into a disposable database, verified a wrong confirmation changed nothing, restored into an empty database, verified counts and preserved types, refused a second non-replace restore, replaced an edited collection when requested and rejected a corrupt backup without clearing existing data. The full 52-test suite passed with disposable MongoDB and Chrome. `OPERATIONS.md` records verified local behavior, logging/monitoring alerts, backup/restore and rollback runbooks, and clearly marks hosted CI, staging/production deployment, alert ownership, external monitoring and production automation as still required.

A GitHub Pages workflow now builds the Blink worker bundles and deploys only `frontend/` through GitHub Actions, with an optional validated `PAGES_API_ORIGIN` repository variable written into `frontend/config.js` at deploy time. `frontend/api.js` supports a configured bare HTTP(S) API origin, uses bearer tokens and `credentials: omit` across origins, preserves same-origin cookie/CSRF behavior and ignores malformed configuration. Unit tests cover origin validation, HTML script ordering, request routing and workflow contents; a browser test serves the frontend from a simulated `/DevTrack/` project subpath and verifies the landing page, demo dashboard, relative Blink worker loading and absence of root-relative asset requests. The first published Pages run has not run yet because the workflow is only in this local branch. The full 58-test suite passed with disposable MongoDB and Chrome.

An automated accessibility audit in `backend/test/accessibility.test.js` loaded the landing, auth, recovery, verify, all workspace views and the signed-in account page at 320, 390, 768, 1024 and 1440 px in dark and light themes with a real browser. It checks document language, `main` landmarks, one visible `h1`, heading order, accessible names, horizontal overflow, text contrast (4.5:1 normal, 3:1 large), reduced-motion behavior, skip-link order, `aria-current`, chart list alternative, dialog focus trapping/wrapping and focus return, keyboard saves and `aria-pressed` controls. Chromium can move focus to `<body>` when tabbing past the last control in a native dialog, so `frontend/dialogs.js` now wraps Tab/Shift+Tab inside the topmost open dialog and is loaded by both `dashboard.html` and `account.html`. Automated checks passed locally. They are regression coverage only: manual keyboard, screen-reader and full interactive-flow audits remain open with checklists and sign-off tables in [ACCESSIBILITY.md](ACCESSIBILITY.md), so the accessibility release gate is not marked complete.

Guarded JSON workspace restore now runs from **Import → Restore workspace JSON** for signed-in workspaces and the labeled demo. Shared validation accepts version 1 `devtrack-workspace` and `devtrack-account-export` payloads up to 2 MB, ignores profile fields, allowlists record fields, validates dates, links, tags, reviews, rounds, timelines and sheet references, and previews ready, duplicate and rejected rows before confirmation. Duplicates are matched by normalized problem/platform, company/role or sheet title against both existing records and earlier rows in the same file; existing records are never overwritten. Accepted rows are saved per record with remapped links to imported or existing owned problem IDs, unmatched links are dropped and counted, and rejected rows are reported without changing accepted rows. The server authenticates before parsing the larger 2 MB body, scopes every query and write to the signed-in owner, rechecks duplicates and returns `400 INVALID_IMPORT` for invalid envelopes. Unit and disposable-MongoDB tests covered validation, envelope and size limits, cross-account isolation, duplicate skipping, link remapping, retry idempotence, rejected-row reporting and oversized-request handling; two browser tests covered signed-in upload/preview/confirm/persistence and demo restore into the labeled browser store. The full 63-test suite passed after a clean `npm ci` (0 vulnerabilities), `npm run check`, frontend syntax checks and `npm run build:blink` with disposable MongoDB and Chrome. That original slice remained a per-record sequence with a non-atomic export; the release-gate follow-up below adds replica-set transactions and an explicit standalone fallback.

## Release-gate follow-up (2026-12-30)

This branch (`feat/release-gates`) implements and locally verifies the six previously open release gates. External accounts and infrastructure remain unprovisioned, and no gate is claimed closed until its hosted/human verification is recorded.

1. **Blink retrieval quality — local improvement verified, gate open.** Porter stemming, stop words and a compact local domain concept/synonym glossary now feed BM25. Hybrid fusion uses a shared threshold-gated linear blend (normalized qualified lexical x 0.4 + semantic similarity; semantic accepted at `>= 0.35` outright or `>= 0.30` when a qualified lexical match supports the same record) with no RRF. `frontend/blink/workflow.js` and `backend/blink/evaluate.js` share the helper. On the synthetic paraphrase fixture: lexical 42/50, semantic 43/50, hybrid 50/50 source recall; false positives 16/50, 7/50, 7/50. Holdout: lexical 45/50, semantic 47/50, hybrid 46/50; false positives 12/50, 0/50, 0/50. The glossary was tuned on paraphrase and holdout was evaluated afterward; both sets are small and synthetic. Residual paraphrase false positives (7/50), holdout misses (4/50) and unseen-synonym/unrelated-query risks keep the safety/relevance gate open. Details and exact commands are in [BLINK_PLAN.md](BLINK_PLAN.md).
2. **Distributed auth rate limits — implemented and locally tested, staging verification open.** `backend/auth-rate-limit.js` stores per-prefix, per-client counters in the MongoDB `authratelimits` collection using atomic pipeline increments and a TTL index on `resetAt`, with separate `register`, `signin`, `recovery` and `confirm` budgets and a per-process in-memory fallback when MongoDB fails. Counters are shared across API instances using the same database and survive process restarts. `DEVTRACK_TEST_RATE_LIMITS=1` relaxes budgets only in non-production. Tests cover shared budgets across server instances, window reset, fallback and route budgets. The real proxy topology, `TRUST_PROXY_HOPS`, load-balanced multi-instance behavior and gateway limits still need staging verification.
3. **Live Google OAuth and real email — contract paths tested locally, live verification open.** `backend/test/google-auth.test.js` (6 tests) exercises the real `google-auth-library` RS256 verification path against a local certificate endpoint via the non-production-only `GOOGLE_CERTS_URL` hook, covering first sign-in, repeat sign-in by stable Google `sub`, unverified email/wrong audience/wrong issuer/tampered-token rejection, no password-account auto-merge, explicit linking after verified-email sign-in, unlink and deletion cascade. `backend/test/mail-delivery.test.js` (3 tests) exercises real HTTP POST delivery to a local endpoint, single-use verification/recovery tokens, session revocation after reset and provider-outage reporting. Live Google Cloud OAuth credentials, an exact-origin consent flow, a real mail provider/domain with SPF/DKIM/DMARC, and a real inbox acceptance run remain external steps documented in [OPERATIONS.md](OPERATIONS.md).
4. **Transactional JSON restore and atomic export — implemented and replica-set tested, staging verification open.** Owner-scoped import validates with explicit allowlists, rechecks duplicates, remaps links, reports rejected rows, caps payloads at 2 MB and authenticates before parsing. On a replica set/sharded cluster, import runs in a transaction, increments the owner's `workspaceRevision` to serialize concurrent restores and rolls back on failure; export reads the profile and all record collections in one snapshot transaction. Responses report `atomic: true`. Standalone MongoDB keeps the guarded per-record fallback and reports `atomic: false`. `backend/test/transactional-import.test.js` passes against a disposable single-node replica set (`rs0` on port 27018) and CI now starts the same replica set. Production must use a replica-set/sharded URI; the hosted concurrency check remains pending.
5. **Manual keyboard and screen-reader audits — automated coverage added, human sign-off open.** `backend/test/accessibility.test.js` runs desktop/mobile/dark/light structural, contrast, overflow, reduced-motion and keyboard/dialog checks against real Chrome, including signed-in `account.html`. `frontend/dialogs.js` fixes Chromium moving focus to `<body>` when tabbing past the last dialog control. Manual keyboard and screen-reader checklists and sign-off tables are in [ACCESSIBILITY.md](ACCESSIBILITY.md); no human audit has been recorded yet.
6. **Hosted CI and local staging verified; hosted provisioning and alert ownership open.** GitHub Pages was fixed and verified live on 2026-12-30 (`https://adityadivine.github.io/DevTrack/`, `config.js`, `dashboard.html?demo=1` and the graph worker returned 200); hosted `DevTrack checks` passed on `09cf342` for merged PR #2, and both the `push` and `pull_request` hosted runs for PR #3 passed on `47bdedb` after fixing the CI replica-set container to listen on and advertise the same mapped port (27018). `Dockerfile` builds a non-root production image with bundled Blink workers and a readiness healthcheck; `docker-compose.staging.yml` runs it with a single-node Mongo replica set and init job; `staging.env.example` documents secrets/config; `backend/tools/healthcheck.js` and `backend/tools/smoke.js` verify `/api/health`, `/api/ready`, demo assets and a full synthetic register/login/record/list/export/delete cycle. Verified locally on 2026-12-30 with Docker Desktop 29.10.2: the image built (`npm ci` in the runtime stage reported 0 vulnerabilities), the Mongo replica set initialized, Compose reported both `mongo` and `web` healthy, `healthcheck.js` and `smoke.js` passed, and `smoke.js --full` returned `"exportAtomic": true` before the stack and volume were removed. Hosted staging/production, alert delivery channels, external monitoring/log drain, scheduled backups and every alert owner in the table in [OPERATIONS.md](OPERATIONS.md) remain unassigned or unprovisioned.

### Local verification (2026-12-30)

- `npm --prefix backend ci`: passed, 0 vulnerabilities.
- `npm --prefix backend run check`, frontend `node --check` on all scripts, and `npm --prefix backend run build:blink`: passed.
- `npm --prefix backend test` against disposable standalone MongoDB (`devtrack_test_release5` on 27017), disposable single-node replica set `rs0` on 27018 (`MONGODB_TRANSACTION_URI=mongodb://127.0.0.1:27018/devtrack_tx?replicaSet=rs0`), a local server on 3100 and Chrome: **79 tests, 79 passed, 0 failed, 0 skipped** in ~26.6 s. This includes the new rate-limit, Google/mail contract, transactional import, accessibility, deployment and Blink retrieval tests plus the existing API/browser/import/backup checks. Spawned test servers now use unique disposable databases (`backend/test/test-database.js`) and the sign-in limiter honors the non-production test relaxation so persistent shared counters cannot leak between tests. One parallel-run browser download timing flake was stabilized by raising that page's default timeout to 10 s.
- Local Docker/Compose stack: with Docker Desktop 29.10.2 running, `docker compose --env-file staging.env -f docker-compose.staging.yml up --build -d` built the image and started healthy `mongo` (single-node replica set) and `web` containers; `healthcheck.js` passed, `smoke.js` passed, and `smoke.js --full` returned `accountCycle: true`, `deleted: true`, `createdId: true` and `exportAtomic: true`. The stack was then removed with `down -v` and the local `staging.env` deleted.
- Hosted CI: PR #3 push and pull-request runs passed on `47bdedb` (`npm ci`, checks, Blink build, audit, replica-set transaction tests and API/browser suite).

### Pending external steps before any gate closes

- Merge PR #3 after review; enable required branch protection checks.
- Merge PR #3 after review; provision hosted staging and production with separate databases, replica-set URIs, unique secrets and HTTPS/TLS; run the hosted smoke, including an `exportAtomic: true` check and multi-instance rate-limit verification.
- Configure live Google OAuth client/origins and real HTTP mail provider/domain/inbox acceptance in staging.
- Assign alert owners, delivery channel, external uptime/error monitoring, log drain, scheduled production backups and a timed restore drill.
- Complete and record the manual keyboard and screen-reader audits in [ACCESSIBILITY.md](ACCESSIBILITY.md).
- Broaden Blink retrieval evaluation (larger/human-labeled, unseen synonyms and negatives) before claiming the relevance/safety target, and keep generation experimental until a reliable grounded smoke/evaluation passes.
