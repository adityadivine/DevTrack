# DevTrack Completion Plan

## Visual Redesign Plan

### Direction

Give DevTrack the focused feel of a coding workspace: information-dense but calm, quick to scan, and built around the user's daily progress. Use familiar productivity patterns without copying LeetCode branding or layout. Keep the product original through a warm chartreuse accent, ink-colored navigation, crisp surfaces, and purposeful typography.

### Design Work

- [x] Replace the generic dashboard cards with a compact workspace shell: persistent sidebar, slim utility header, and clear content hierarchy.
- [x] Make progress the first viewport signal: concise stat tiles, recent DSA activity, and application pipeline.
- [x] Present records as structured rows with readable metadata, difficulty/status cues, and direct edit/delete actions.
- [x] Make add-entry forms visually compact and usable, with labels and consistent control states.
- [x] Align landing, login, and registration pages to one type scale, spacing system, palette, and button language.
- [x] Use responsive breakpoints to convert the desktop sidebar to a compact mobile navigation and stack data regions cleanly.
- [x] Verify keyboard focus, readable contrast, empty states, saved theme state, and 320px-wide layouts.

### Visual Acceptance Checks

- [x] Dashboard reads as a purposeful developer productivity tool, not a generic card-based admin template.
- [x] The user can distinguish DSA progress from job pipeline at a glance.
- [x] No horizontal overflow or clipped controls at desktop, tablet, or mobile widths.
- [x] Existing authentication and tracker interactions still work after the visual changes.

## 1. Project Goal

Deliver a complete, secure, responsive, and testable full-stack DevTrack application that supports:

- Email/password and Google authentication
- JWT-protected DSA tracking
- JWT-protected job application tracking
- Per-user CRUD operations
- Responsive dashboard and authentication pages
- Persistent dark mode
- Automated setup and verification

---

## 2. Current State Assessment

### Implemented

- Express server with MongoDB/Mongoose
- Email registration and login
- Google ID-token login
- bcrypt password hashing
- JWT issuance and protected routes
- DSA and application CRUD APIs
- Basic dashboard, login, and registration UI
- Dark mode persistence

### Known Gaps and Defects

1. `frontend/script.js` references `data` before it is declared, so dashboard initialization can stop with a JavaScript error.
2. DSA and application statistics are not consistently rendered or updated.
3. API success and error handling is inconsistent.
4. Google client ID is hard-coded in the frontend instead of using configuration.
5. Backend environment values are not fully configurable.
6. MongoDB schemas lack required fields, uniqueness, trimming, and validation.
7. CRUD update operations may allow protected fields such as `userId` to be modified.
8. Numeric `id` values do not provide reliable MongoDB ownership-safe updates.
9. Registration and login do not have consistent JSON error responses.
10. No automated tests, health checks, or test database configuration exist.
11. The README mentions `frontend/index.html`, but the workspace only contains `login.html`; login-related navigation is inconsistent.
12. `frontend/style.css` contains literal ```css fences and needs a full responsive cleanup and dark-mode audit.
13. There is no `.env.example`, request validation library, rate limiting, or centralized API configuration.
14. There is no real Google OAuth configuration validation or logout/account-state UX.
15. No deployment configuration or production security settings exist.

---

## 3. Implementation Phases

### Phase 1: Stabilize the Current Application

- [ ] Fix the frontend startup error in `frontend/script.js`.
- [ ] Remove or replace the undefined `data` reference at the top of the file.
- [ ] Initialize all dashboard elements only after the DOM is ready.
- [ ] Add a shared API base URL, such as `http://localhost:3000` in development.
- [ ] Create a reusable, consistent `fetchWithAuth` response handler.
- [ ] Add a shared JSON success/error response format for backend routes.
- [ ] Add loading states and disable submit buttons during requests.
- [ ] Add user-facing success and error messages instead of browser-only `alert()` calls where practical.
- [ ] Prevent form submission while fields are empty or invalid.
- [ ] Fix empty-state behavior for DSA entries and applications.

**Exit criteria:** Pages load without console startup errors and the existing dashboard can list, add, edit, and delete records.

---

### Phase 2: Repair and Standardize the Frontend

- [ ] Create or restore `frontend/index.html` as the public landing page and ensure all links point to valid pages.
- [ ] Decide whether `login.html` is the only landing/auth page or keep a distinct marketing page.
- [ ] Add a single active navigation state and responsive mobile navigation.
- [ ] Replace prompt-based editing with accessible edit modals or inline forms.
- [ ] Add delete confirmations.
- [ ] Escape or safely render user-entered values in DOM elements.
- [ ] Render DSA/application counts whenever data changes.
- [ ] Add filtering and sorting for DSA entries and applications.
- [ ] Improve status and difficulty option consistency.
- [ ] Add client-side validation for name, email, password, confirmation, and terms acceptance.
- [ ] Add a token expiry check and automatic redirect without relying only on a 401 response.
- [ ] Ensure Google and email authentication both store the issued JWT consistently.
- [ ] Move Google client ID to a frontend-safe environment or deployment configuration.

**Exit criteria:** Core flows are usable on mobile and desktop, editing is not performed through prompts, and navigation is complete.

---

### Phase 3: Rebuild Backend Structure and Configuration

- [ ] Split `server.js` into a maintainable structure:
  - `src/app.js`
  - `src/server.js`
  - `src/config/env.js`
  - `src/config/database.js`
  - `src/middleware/auth.js`
  - `src/models/`
  - `src/routes/`
  - `src/controllers/`
- [ ] Add `PORT`, `MONGODB_URI`, `JWT_SECRET`, and `GOOGLE_CLIENT_ID` environment configuration.
- [ ] Add a validated `.env.example` file.
- [ ] Require a sufficiently strong JWT secret in development and production.
- [ ] Configure CORS with an explicit allowed origin instead of allowing every origin.
- [ ] Add a MongoDB connection retry/error strategy and graceful shutdown.
- [ ] Add `GET /api/health` for dependency verification.
- [ ] Add centralized 404 and error middleware.
- [ ] Replace `res.send()` strings with structured JSON responses.

**Exit criteria:** The backend starts with environment configuration, exposes health information, and has clear module boundaries.

---

### Phase 4: Improve Data Models and Validation

- [ ] Add timestamps to all schemas.
- [ ] Make user name and email required and trimmed.
- [ ] Store normalized lowercase email values.
- [ ] Enforce unique email indexes.
- [ ] Enforce enum values for provider, DSA difficulty, and application status.
- [ ] Make DSA problem, platform, difficulty, and `userId` required.
- [ ] Make application company, role, status, and `userId` required.
- [ ] Replace mutable numeric `id` fields with MongoDB `_id` values for CRUD operations.
- [ ] Prevent updates from changing `userId`, `provider`, `_id`, or ownership fields.
- [ ] Add server-side length limits and input normalization.
- [ ] Add ObjectId validation for route parameters.
- [ ] Use `findOneAndUpdate` or `findOneAndDelete` with both record ID and authenticated user ID.

**Exit criteria:** Invalid or unauthorized data requests are rejected, and users cannot access or modify another user's records.

---

### Phase 5: Secure Authentication

- [ ] Normalize and validate registration/login inputs on the server.
- [ ] Reject duplicate emails with a non-enumerating, consistent response.
- [ ] Ensure Google users cannot authenticate through password login.
- [ ] Ensure local users cannot sign in with a Google account accidentally conflicting with an existing account.
- [ ] Define the intended account-linking behavior and implement it explicitly.
- [ ] Add password length and character validation before bcrypt hashing.
- [ ] Add a password reset flow or clearly mark it as unsupported.
- [ ] Add token expiration handling and a clear unauthorized response.
- [ ] Consider short-lived JWTs and refresh token support if production-ready sessions are required.
- [ ] Use secure cookies if authentication is migrated from localStorage; otherwise document localStorage XSS tradeoffs.
- [ ] Add rate limiting to authentication and mutation routes.
- [ ] Add security headers such as Helmet.
- [ ] Do not log secrets or full credential payloads.
- [ ] Add Google OAuth audience and issuer verification checks supplied by `google-auth-library`.

**Exit criteria:** Authentication routes have server-side validation, clear errors, ownership isolation, and reasonable abuse protection.

---

### Phase 6: API and UX Consistency

- [ ] Standardize REST routes under `/api/auth`, `/api/dsa`, and `/api/applications` or preserve the existing routes consistently.
- [ ] Add pagination and optional search/filter/query parameters.
- [ ] Add sorting for newest, oldest, difficulty, status, company, or platform.
- [ ] Add one dashboard load call for counts and recent entries if performance requires it.
- [ ] Add optimistic UI updates only after response validation or remove them entirely.
- [ ] Prevent duplicate submissions while requests are pending.
- [ ] Show stale, loading, empty, error, and success states.
- [ ] Add accessible labels, focus styles, ARIA attributes, and keyboard-friendly controls.
- [ ] Use semantic HTML for forms, lists, buttons, and navigation.
- [ ] Ensure success/error messages are announced to screen readers.

**Exit criteria:** API behavior is predictable and the interface provides clear feedback for every operation.

---

### Phase 7: CSS and Responsive Design

- [ ] Remove all accidental markdown/code fences from `frontend/style.css`.
- [ ] Consolidate conflicting layout, navbar, form, sidebar, and dark-mode rules.
- [ ] Organize CSS into reset, layout, components, auth pages, dashboard, and utilities.
- [ ] Complete the registration page layout and dark-mode styles.
- [ ] Add a real login-page layout separate from the marketing card if needed.
- [ ] Add responsive breakpoints for tablet and mobile.
- [ ] Ensure sidebar and navigation do not overflow or clip on small screens.
- [ ] Verify form controls, eye buttons, cards, lists, dialogs, and footer fit at 320px width.
- [ ] Add visible focus states and sufficient color contrast.
- [ ] Add reduced-motion support.
- [ ] Verify dark mode across every page and dashboard component.
- [ ] Remove hard-coded placeholder links or connect them to real destinations.

**Exit criteria:** The full app passes basic desktop and mobile visual review with no layout overflow or broken styles.

---

### Phase 8: Automated Testing

- [ ] Configure Jest or Node's built-in test runner and Supertest.
- [ ] Use an isolated test MongoDB database or mongodb-memory-server.
- [ ] Add model tests for validation and uniqueness.
- [ ] Add registration and login tests.
- [ ] Add Google authentication mock/tests.
- [ ] Add JWT middleware tests for missing, invalid, expired, and valid tokens.
- [ ] Add DSA CRUD tests, including cross-user authorization checks.
- [ ] Add application CRUD tests, including cross-user authorization checks.
- [ ] Add frontend unit tests for validation and API helpers if a framework is introduced.
- [ ] Add browser-level smoke tests for registration, login, add/edit/delete, logout, and theme switching.
- [ ] Add test scripts to `backend/package.json`.
- [ ] Add coverage reporting and a minimum coverage target.

**Exit criteria:** Automated tests cover authentication, authorization, and each core CRUD feature.

---

### Phase 9: Developer Experience and Documentation

- [ ] Add complete backend setup instructions, including MongoDB installation or Atlas configuration.
- [ ] Add `npm install` and `npm run dev` instructions.
- [ ] Document Google OAuth setup and authorized JavaScript origins.
- [ ] Add frontend serving instructions using a static server rather than `file://`.
- [ ] Correct the README project structure to match the real workspace.
- [ ] Document environment variables and JWT expiration behavior.
- [ ] Document API routes, request bodies, and response formats.
- [ ] Add troubleshooting for MongoDB, CORS, Google OAuth, and port conflicts.
- [ ] Add npm scripts for formatting and linting.
- [ ] Add ESLint and Prettier or document a consistent style baseline.
- [ ] Include a `.env.example` and confirm secrets are never committed.

**Exit criteria:** A new developer can configure and run the project in a clean environment from the README.

---

### Phase 10: Production Readiness and Deployment

- [ ] Set environment-specific logging and avoid verbose development output in production.
- [ ] Use a managed MongoDB instance.
- [ ] Configure HTTPS and trusted frontend/backend origins.
- [ ] Set secure CORS and Google OAuth origins.
- [ ] Add Docker support if deployment parity is desired.
- [ ] Add CI for lint, tests, build, and security checks.
- [ ] Add dependency and secret scanning.
- [ ] Configure backend hosting and frontend static hosting.
- [ ] Add a production health check and startup verification.
- [ ] Add backup, retention, and user-data deletion policies if storing real users.
- [ ] Add analytics or monitoring only after privacy requirements are defined.
- [ ] Create a release checklist and rollback procedure.

**Exit criteria:** The app can be deployed reproducibly with no hard-coded credentials or local-only assumptions.

---

## 4. Recommended Execution Order

1. Fix `frontend/script.js` startup and dashboard rendering.
2. Stabilize API request/error handling.
3. Secure and refactor backend models/routes.
4. Replace prompt editing and improve dashboard UX.
5. Repair CSS and responsive layout.
6. Add automated tests.
7. Finalize documentation and deployment configuration.

---

## 5. Verification Checklist

- [ ] `npm install` succeeds from `backend/`.
- [ ] MongoDB connects successfully.
- [ ] Backend health endpoint returns success.
- [ ] Registration creates one normalized user and validates duplicate emails.
- [ ] Password login returns a JWT.
- [ ] Google login returns a valid application JWT.
- [ ] Invalid or missing tokens are rejected.
- [ ] Expired tokens redirect or log out the user.
- [ ] A user can only read, edit, or delete their own DSA entries.
- [ ] A user can only read, edit, or delete their own applications.
- [ ] Dashboard counts match the actual data.
- [ ] Add/edit/delete operations update the UI correctly.
- [ ] Logout clears all authentication state.
- [ ] Dark mode works and persists across all pages.
- [ ] Mobile, tablet, and desktop layouts have no major overflow.
- [ ] Automated tests pass.
- [ ] No secrets are committed to Git.
- [ ] README setup steps work from a clean machine.

---

## 6. Definition of Done

The project is complete when all core workflows work end to end, every protected resource is isolated per user, authentication and configuration are secure, the interface is responsive and accessible, automated tests pass, setup is documented, and deployment can be performed without relying on local-only hard-coded values.
