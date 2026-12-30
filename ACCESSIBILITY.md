# DevTrack accessibility verification

This document separates automated browser checks from the manual keyboard and
screen-reader audit. Automated checks pass locally; the manual audit below has
**not yet been signed off** by a human tester, so the accessibility release gate
remains open. See [PLAN.md](PLAN.md) for release-gate status.

## Automated coverage (verified locally)

`backend/test/accessibility.test.js` runs with the real Chromium browser when
`BLINK_BROWSER_MODULE` and `BLINK_BROWSER_EXECUTABLE` are set. With
`DEVTRACK_TEST_URL` pointing at a disposable test server it also checks the
signed-in account page.

The suite covers:

- Public pages (`index.html`, `login.html`, `register.html`, `recovery.html`,
  `verify.html`), every demo workspace view and the signed-in `account.html` at
  320, 390, 768, 1024 and 1440 px (360 px and 1440 px are the minimum product
  targets; 320/390/768/1024 add narrower checkpoints).
- Dark and light themes for horizontal overflow, document language, `main`
  landmarks, one visible `h1`, heading-level order, accessible names on rendered
  interactive controls, and text/background contrast (4.5:1 normal, 3:1 large).
- Reduced motion: no running animations or animation names in `reduce` mode;
  landing animation still runs with `no-preference`.
- Keyboard progression: the skip link is the first tab stop, shows a visible
  focus ring, moves to `#main`, and the next Tab enters main content.
- Workspace navigation updates `aria-current="page"`; the activity chart exposes
  seven list items through an accessible list named "Daily solved problems".
- The command palette opens with Ctrl+K, keeps Tab focus inside the modal dialog,
  closes on Escape or its Close button, and returns focus to its trigger.
- The entry editor starts on its first field, keeps Tab focus inside, returns
  focus to the opener on Escape/Cancel, saves by keyboard, announces
  "Entry saved." in the live region, and leaves focus on a connected control.
- Application list/board buttons expose `aria-pressed` state and activate from
  the keyboard.
- The account page delete confirmation dialog is labelled, keeps focus inside
  (wrapping past the last control, including through Chromium's `<body>` focus
  quirk via `frontend/dialogs.js`), passes the contrast/structure audit while
  open, closes on Escape and returns focus to the delete button.

Run it from the repository root:

```powershell
# Optional live-server checks:
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/devtrack_test'
$env:DEVTRACK_TEST_URL = 'http://127.0.0.1:3000'
$env:BLINK_BROWSER_MODULE = "$PWD\backend\node_modules\playwright-core"
$env:BLINK_BROWSER_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node --test backend/test/accessibility.test.js
```

The automated checks are regression coverage, not a substitute for a person
using assistive technology. They do not judge announcement quality, reading
order in a screen reader, speech verbosity, custom control discoverability,
zoom/reflow at 400%, or real touch/keyboard switching.

## Manual keyboard audit checklist

Record tester, date, browser/version, operating system and pass/fail for each
row. Test at 100% and 200% browser zoom, and at 320 px and 1440 px widths in
both themes. Use only a keyboard (no mouse/touch) until a step explicitly ends
in a mouse-only control.

| # | Flow | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| K1 | Landing page | Load `index.html`; press Tab from the address bar repeatedly | Every interactive element is reachable in visual order; theme switch and both actions have visible focus rings; no focus trap | |
| K2 | Demo entry | Tab to **Try the demo**, press Enter | Demo workspace opens; the skip link is available; only one `h1` is exposed | |
| K3 | Skip link | Reload demo dashboard without a hash; press Tab once, inspect focus ring, press Enter | "Skip to content" receives focus visibly, jumps to `#main`; next Tab is not in the navigation rail | |
| K4 | Workspace navigation | Use Tab/Enter on every sidebar destination (Overview, Practice, Applications, Study sheets, Weekly report, Blink, Import) | Focus stays visible; `aria-current="page"` follows selection; no dead-end or focus loss after rerender | |
| K5 | Overview agenda | Change Today/Overdue/Upcoming scope with arrow keys; activate a quick action | Radio group works with arrow keys; scope changes announcement/content; quick action saves and returns focus predictably | |
| K6 | Activity chart | Reach the chart section and read its list alternative | Seven daily values and "solved in the last 7 days" are reachable as text/list; visual bars are not the only source of the data | |
| K7 | Command palette | Press Ctrl+K (Cmd+K on macOS); Tab through every result; type a query; press Enter on a result; reopen and press Escape | Dialog opens with focus in search; Tab never reaches the dimmed page; Escape/Close returns focus to the opener; Enter opens the chosen record or view | |
| K8 | Add/edit problem | Open **Log problem**, fill required fields, submit invalid values, fix them and save; repeat for edit and Cancel | Validation errors are announced/read near the field; inputs are preserved; Escape/Cancel returns to opener; success is announced | |
| K9 | Delete problem | Open edit, choose Delete, inspect confirmation, Cancel once then confirm | Confirmation names the item, traps focus, Escape/Cancel returns to edit or opener, delete announces result | |
| K10 | Applications board | Switch List/Board with Enter/Space; change stage via editor; check counts | Pressed state is exposed; stage edit saves and updates counts; no keyboard-only drag action is required | |
| K11 | Study sheets | Create, rename, add/remove problems, delete | All controls reachable; errors focusable; focus returns after dialogs; list updates announced | |
| K12 | Import CSV/JSON | Choose file, map columns/preview JSON, reject invalid rows, retry/import | Errors identify rows; results and rejected rows are reachable and announced; demo does not write signed-in data | |
| K13 | Blink | Run a standard query, change source categories, open a citation; try a no-results query; toggle semantic mode only if local model is available | Loading/error/result states announce; source links return to the right record; no keyboard trap; model failure falls back to standard mode | |
| K14 | Sign in/register | Tab through login/register/recovery/verify pages; toggle password; submit invalid then valid data | Labels, error alerts and buttons are operable; password toggle state is clear; focus moves to errors; no keyboard trap | |
| K15 | Account page | Sign in, then review sessions, export, link/unlink Google (if configured), open delete dialog, cancel with Escape, sign out everywhere | All controls reachable; dialog wraps and returns focus to delete button; export/sign-out feedback is announced; session list actions are labelled | |
| K16 | Reduced motion | Enable OS reduce motion (or DevTools emulation), reload landing/demo and open dialogs | No entrance/view animations; focus and functionality unchanged | |
| K17 | Zoom/reflow | Set browser zoom to 200% and 400% at 1280 px (equivalent to 640 px and 320 px CSS width) on landing, practice, applications, Blink and account | No horizontal page scrolling, clipped controls or overlapping content; text remains readable | |

## Manual screen-reader audit checklist

Run at least one Windows screen reader (NVDA with Chrome/Firefox or Narrator
with Edge) and one macOS/iOS screen reader (VoiceOver with Safari or VoiceOver
iOS) if available. Record the version and browser in the sign-off table.

| # | Scenario | Screen-reader steps | Expected announcement/behavior | Result |
| --- | --- | --- | --- | --- |
| S1 | Page landmarks and titles | Load landing, sign-in, dashboard demo and account while screen reader is running | Page title, language, banner/navigation/main/contentinfo landmarks and headings are announced; one `h1` per page; decorative marks are ignored | |
| S2 | Skip link and navigation | Press Tab once, activate skip link, then browse landmarks and sidebar links | "Skip to content" announced; focus lands in main; current view link announces current page; labels are not read as ambiguous "link" | |
| S3 | Activity chart equivalent | Navigate to Overview chart by headings/list navigation | Chart/list name "Daily solved problems" and each day's solved count are announced as readable text; summary is equivalent to visual bars | |
| S4 | Form labels and errors | Submit empty/invalid login, problem, application and import forms | Labels and required/format errors are announced; error `role="alert"` is spoken; invalid field is reachable and described; no generic "error" only | |
| S5 | Status announcements | Save a problem, run import, cancel a dialog, trigger loading/error/retry in Blink | Status changes in `role="status"`/live region announce once with clear wording; errors interrupt appropriately; hidden stale messages are not read | |
| S6 | Modal dialog announcement | Open command palette, editor and delete-confirm dialogs | Dialog name and modal role are announced; virtual cursor does not read background page; Escape closes; focus returns to trigger and is announced | |
| S7 | Applications board and filters | Switch List/Board, change stage filter and sort; inspect pressed/selected states | Control role, name and pressed/selected state are announced; list/board changes are understandable and not silent | |
| S8 | Blink sources and citations | Ask a question with sources, open a citation, switch category off, trigger a no-results answer | Question, answer, source links and category checkboxes are read in logical order; source links name the record; no-results message is honest and announced | |
| S9 | Account and session controls | Browse profile, sessions, export, Google link, delete form and dialog | Each button has a unique name including the session it revokes; confirmation copy and irreversible action warning are read; delete dialog returns focus | |
| S10 | Recovery and verification | Open a recovery/verification link, submit a new password and confirm success/error | Heading, token status and result/error are announced; focus is managed; success message tells the next step | |
| S11 | Blink semantic/generation opt-in (if enabled) | Start model download, cancel or wait for failure, confirm consent text | Model size/consent status, progress, errors and fallback to standard mode are announced and do not trap focus | |

## Sign-off

| Area | Tester | Date | OS / browser / AT versions | Result | Issues filed |
| --- | --- | --- | --- | --- | --- |
| Automated audit | Local CI/browser test | 2026-12-30 | Windows 11, Node 22.15, Chrome, Playwright-core | Passed locally | None in automated scope |
| Manual keyboard audit | _TODO_ | | | Not yet performed | |
| Manual screen-reader audit (NVDA/Narrator) | _TODO_ | | | Not yet performed | |
| Manual screen-reader audit (VoiceOver, if available) | _TODO_ | | | Not yet performed | |

The accessibility release gate stays open until a human completes and records
the manual sections above, including any fixes and a repeat verification.
