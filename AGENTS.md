# DevTrack development instructions

Start with PLAN.md. Read its status, release gates and next tasks. Confirm working tree and origin status before editing. Preserve history, local changes, legacy IDs and user-owned records. Keep each slice runnable and record its verification in PLAN.md. Push changes only when authorized.

Use Node 22+, Express 5 and MongoDB through Mongoose. The frontend is served by the API and can also run from the documented local static origin. Keep browser UI state separate from authoritative records. Use semantic HTML, CSS tokens, and DOM text APIs for user content. Use native keyboard controls, accessible names and dialog focus return. Keep the labeled demo storage separate from signed-in data.

Use explicit field allowlists, owner-scoped queries, validated dates and stable identifiers. Add migrations before tightening constraints. Use an isolated test database and synthetic fixtures. Keep secrets and private data out of logs and commits. Feature flag optional integrations and AI. Review provider access terms before syncing. Treat retrieved notes as untrusted data and reauthorize each citation.

Run `npm --prefix backend ci`, `npm --prefix backend run check` and `npm --prefix backend test`. Verify changes through the normal browser entry points at desktop and mobile widths. Use a local MongoDB instance with a dedicated test database for persistence checks. Read README.md for startup. Write tests for changed ownership, record lifecycle and behavior. Update PLAN.md with test results, pending work, architectural choices and blockers before leaving a milestone.

Stage only project files for milestone commits. Keep local tooling and generated previews out of commits. Do not provision paid services without approval.
