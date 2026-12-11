# Verified Test & Coverage Report

> Updated on 2026-12-12 against an isolated Neon PostgreSQL test branch (`qa-isolated-test`, branch ID `br-cold-fog-biofuxlr`, PostgreSQL 18) leaving the `production` branch (`br-bitter-union-biyskx3p`) untouched. Every metric below comes directly from observed terminal outputs, coverage reports, and Playwright/HTTP runs in this workspace.

---

## 1. Executive Summary

| Verification Layer | Command | Suites / Files | Passed | Failed | Skipped | Key Coverage / Metric |
|---|---|---|---|---|---|---|
| **Backend (Unit + API + Security + Real PostgreSQL)** | `npm --prefix backend run test:coverage` | 16 suites | **199** | 0 | 0 | **93.02% Stmts** \| **77.08% Branch** \| **97.32% Funcs** \| **92.94% Lines** (`98.82%` services stmts) |
| **Frontend (Vitest + RTL)** | `npm --prefix frontend run test:coverage` | 8 files | **45** | 0 | 0 | **88.11% Stmts** \| **83.30% Branch** \| **84.67% Funcs** \| **88.11% Lines** (`94.55%` components) |
| **E2E (Real Chrome via Playwright)** | `npm run test:e2e` | 3 specs | **10** | 0 | 0 | Journeys 1–3 + weird inputs, double-click, mid-session 401 expiry, two-tab last-seat race, network-drop recovery, Back/Forward/Refresh URL sync, modal keyboard trap, & 8 desktop/mobile screenshots (`1.3m`) |
| **Static Quality Gates** | `format:check`, `lint`, `typecheck`, `build` | Backend + Frontend | All pass | 0 errors | 0 | `eslint`: 0 errors (1 pre-existing warning in `AuthContext.tsx:127`); Prettier, `tsc --noEmit`, `tsc -p tsconfig.build.json`, & `vite build` clean |
| **Total Automated Suite** | Backend + Frontend + E2E | **27 suites** | **254** | **0** | **0** | **100% passing across all test layers** |

---

## 2. Source Specifications & Requirement Alignment

All requirements and qualitative checks were cross-checked directly against the three source PDFs in `.user_uploaded/`:

1. **`media_1796932721024_0ff9da4f.pdf`** (4 pages — *TDD Kata: Event Ticket Booking System*): Primary functional contract covering required REST endpoints (`/api/auth/*`, `/api/events/*`, `/api/bookings/*`), 8 mandatory event fields, unique event code, whole-number ticket count (`1..seatsAvailable`), blocking past events, historical price snapshot (`unitPrice`, `totalPrice`, `status`), single-owner pre-start cancellation without double refund, React/Tailwind SPA flows (including disabled `Book` button when sold out or started, and `Cancel` button strictly on cancellable bookings), strict Red-Green-Refactor TDD, AI co-authorship trailers, and deliverables (`README.md`, test report, unedited `prompts/`).
2. **`media_1796932721024_19436347.pdf`** (2 pages — *Incubyte pre-placement talk FAQ*): Evaluation criteria emphasizing `"the HOW"` (modular layering, SOLID boundaries, clean code, pragmatic craft rather than bulk copy-pasted AI output).
3. **`media_1796932721024_56768336.pdf`** (4 pages — *Software Craftsperson Apprentice Job Description*): Craft expectations around Write Tests First (TDD), Clean Code, RDBMS/performance safety, and end-to-end ownership.

**Recorded Ambiguities / Intentional Design Decisions (`docs/decisions/`):**

- **Event Categories (`schema.prisma` vs PDF example list):** PDF 1 specifies `Category (e.g., concert, conference, sports, theatre)`. `prisma/schema.prisma` defines `CONCERT`, `CONFERENCE`, `SPORTS`, `THEATRE`, `WORKSHOP`, and `OTHER` at the DB enum level, while `event.validator.ts` restricts API creation and search to the four primary values (`CONCERT`, `CONFERENCE`, `SPORTS`, `THEATRE`).
- **ADR Resolutions Applied Cleanly:** `GET /api/events` requires authentication (`ADR-001`), `DELETE /api/events/:id` soft-deletes events and transitions confirmed bookings to `CANCELLED` (`ADR-002`), `PUT /api/events/:id` rejects direct `seatsAvailable` modifications with `400` (`ADR-003`), and Admins may create/edit past events while bookings/cancels reject `startsAt <= now()` (`ADR-004`).

---

## 3. Defects Found & Fixed via Test-First Remediation

### Prior QA Remediation Rounds (Committed History)

1. **Mid-Session Expired JWT Zombie State (`frontend/src/api/client.ts`, `frontend/src/context/AuthContext.tsx`):** Added `stagepass:unauthorized` auto-logout on protected `401` responses and wrapped non-JSON proxy errors as `ApiError` (`db9133f` -> `57427f2`).
2. **Rapid Double-Submit & Open-Modal Live Seat Sync (`frontend/src/components/BookModal.tsx`, `frontend/src/pages/EventsDashboardPage.tsx`):** Added synchronous `submittingRef` guard in `BookModal` and derived live `selectedEvent` seat counts (`148d173` -> `d2dd0ac`).
3. **Unescaped SQL `LIKE` Wildcards in Event Search (`backend/src/repositories/prisma-event.repository.ts`):** Switched literal `%`/`_` filtering from `ILIKE` to parameterized `strpos(LOWER(col), LOWER($term)) > 0` (`354199b` -> `c2e5414`).
4. **Flaky Wildcard Substring Match in Admin E2E (`e2e/admin-and-responsive.spec.ts`):** Awaited modal close and used `\b50\b` assertion (`3b76d85`).

### Current QA Audit Defects Found, Reproduced (RED), Fixed (GREEN), & Verified

5. **Modal Keyboard Focus Containment & Restoration (`BookModal.tsx`, `MyBookingsPage.tsx`, `AdminDashboardPage.tsx` -> `frontend/src/hooks/useDialogFocus.ts`):**
   - **Defect:** Live Chrome keyboard navigation (`Enter` on `Book`) left `document.activeElement` outside `[role="dialog"]`, allowing `Tab` to escape into background page controls, and `Escape`/dismiss failed to restore focus to the triggering button across booking, cancellation, and admin modals.
   - **RED -> GREEN:** Added failing focus-trap/restoration assertions in [`EventBooking.test.tsx`](../frontend/src/components/EventBooking.test.tsx), [`AdminDashboard.test.tsx`](../frontend/src/pages/AdminDashboard.test.tsx), and [`MyBookingsPage.test.tsx`](../frontend/src/pages/MyBookingsPage.test.tsx); implemented [`useDialogFocus.ts`](../frontend/src/hooks/useDialogFocus.ts) and wired `dialogRef` + `tabIndex={-1}` across all 5 modal dialogs, plus verified in real Chromium (`e2e/qa-adversarial.spec.ts`).

6. **Infinite Hung-Request Loading Trap (`frontend/src/api/client.ts`):**
   - **Defect:** `fetch` calls had no client-side `AbortController` timeout. Live browser emulation of a hung `/book` request left the modal disabled on `"Confirming..."` with `Close`/`Escape` locked indefinitely.
   - **RED -> GREEN:** Added fake-timer `AbortSignal` timeout test in [`client.test.ts`](../frontend/src/api/client.test.ts), added `AbortController` timeout handling in [`client.ts`](../frontend/src/api/client.ts) mapping client timeouts to `ApiError(408, 'REQUEST_TIMEOUT', ...)`, and later increased `DEFAULT_REQUEST_TIMEOUT_MS` to `60_000` (`60s`) alongside `VITE_API_BASE_URL` trailing-slash/`/api` normalization (`fe34527`) to accommodate Render free-tier cold starts.

7. **Missing Synchronous Double-Submit Locks on Admin & Cancellation Actions (`AdminDashboardPage.tsx`, `MyBookingsPage.tsx`):**
   - **Defect:** While `BookModal` guarded against same-tick double submits with a ref, `handleSaveEvent`, `handleConfirmAddSeats`, `handleConfirmDeleteEvent`, and `handleConfirmCancel` relied solely on async React state (`isSavingForm`, `isAddingSeats`, `isDeleting`, `isCancelling`), permitting duplicate calls within the same tick before disable re-render.
   - **RED -> GREEN:** Added synchronous `fireEvent.submit` / `fireEvent.click` double-trigger regression tests in [`AdminDashboard.test.tsx`](../frontend/src/pages/AdminDashboard.test.tsx) and [`MyBookingsPage.test.tsx`](../frontend/src/pages/MyBookingsPage.test.tsx); added `savingFormRef`, `addingSeatsRef`, `deletingEventRef`, and `cancellingRef` guards.

8. **Stale Events, Useless Retry Button, & Persistent Filter Alerts on Invalid URL Query Navigation (`EventsDashboardPage.tsx`, `EventSearchFilters.tsx`):**
   - **Defect:** Navigating to invalid URL query params (e.g. `/?minPrice=5000&maxPrice=100`) left stale previously-fetched events rendered beneath the error banner and rendered a `"Retry"` button instead of allowing `"Clear filters"`, while stale local filter validation alerts remained visible when `initialValues` synced back on reset/Back navigation.
   - **RED -> GREEN:** Added regression test in [`EventsDashboard.test.tsx`](../frontend/src/pages/EventsDashboard.test.tsx); updated `EventsDashboardPage.tsx` to clear stale `events` and offer `"Clear filters"` on client URL validation errors, and cleared `validationError` in `EventSearchFilters.tsx` when `initialValues` synchronizes, plus verified in Chrome Back/Forward/Refresh E2E (`e2e/qa-adversarial.spec.ts`).

9. **PostgreSQL `INT4` Overflow Returning HTTP 500 on Seat Restoration (`backend/src/repositories/prisma-booking.repository.ts`):**
   - **Defect:** `cancelBookingAtomically` performed `tx.event.update({ seatsAvailable: { increment: updatedRow.tickets } })` without guarding `MAX_PG_INT - tickets`. When `book` + `addSeats` pushed `seatsAvailable` near `2,147,483,647`, cancelling caused an uncaught PostgreSQL SQLSTATE `22003` HTTP `500` instead of a clean `400 VALIDATION_ERROR`.
   - **RED -> GREEN:** Reproduced HTTP `500` against real Neon PostgreSQL in [`bookings.db.api.test.ts`](../backend/tests/integration/bookings.db.api.test.ts) (`Expected: 400`, `Received: 500`); updated `cancelBookingAtomically` to perform a conditional `tx.event.updateMany` with `seatsAvailable <= MAX_PG_INT - tickets` inside the transaction (plus `22003`/`P2020` fallback catch), rolling back the booking cleanly and returning `400 VALIDATION_ERROR`.

10. **Stale Deleted-User JWT Returning HTTP 500 on `POST /api/events/:id/book` (`backend/src/repositories/prisma-booking.repository.ts`):**
    - **Defect:** Because `bookTicketsAtomically` joins directly against `users(id)` via the `bookings_user_id_fkey` foreign key in PostgreSQL, a valid non-expired JWT whose user account was later deleted triggered an unhandled SQLSTATE `23503` HTTP `500`.
    - **RED -> GREEN:** Added failing PostgreSQL integration test in [`bookings.db.api.test.ts`](../backend/tests/integration/bookings.db.api.test.ts) (`5fff36e`, confirming `Received: 500`, `Expected: 401`), then caught SQLSTATE `23503` in [`prisma-booking.repository.ts`](../backend/src/repositories/prisma-booking.repository.ts) (`ea85d1e`), verifying `!userExists` and throwing `UnauthorizedError` (`401 UNAUTHORIZED`) with `seatsAvailable` unchanged (`26 / 26` in `bookings.db.api.test.ts`, `199 / 199` full backend).

---

## 4. Backend Suite Breakdown & Coverage (`npm --prefix backend run test:coverage`)

Run with Jest `--runInBand --coverage` against isolated Neon PostgreSQL branch `qa-isolated-test` (`br-cold-fog-biofuxlr`): **16 suites passed, 199 tests passed (137.62 s)**.

### 4.1 Per-Suite Test Counts

| Suite File | Layer | Tests | Status | Focus Areas |
|---|---|---|---|---|
| `tests/health.api.test.ts` | API | 1 | PASS | `/api/health` readiness response |
| `tests/unit/auth.service.test.ts` | Unit | 18 | PASS | Registration, bcrypt hashing, `USER` role lock, exact password/name length bounds, login |
| `tests/unit/auth.middleware.test.ts` | Unit | 13 | PASS | Bearer JWT parsing, signature/expiry/claims validation, `ADMIN` RBAC guard |
| `tests/unit/event.service.test.ts` | Unit | 53 | PASS | Unique uppercase code, search filters, exact string length bounds, `0`-paise events, strict update rejection, `ADR-004` rescheduling |
| `tests/unit/booking.service.test.ts` | Unit | 20 | PASS | Ticket bounds, past/sold-out rejection, immutable price snapshots, cancel ownership, idempotency pass-through |
| `tests/unit/tx-retry.test.ts` | Unit | 2 | PASS | Bounded retry logic for PostgreSQL `40P01` deadlocks / serialization failures |
| `tests/api/auth.api.test.ts` | API (Fake Repos) | 9 | PASS | Auth Zod schema rejection, generic `401`, privilege escalation guard, JSON error format |
| `tests/api/security.api.test.ts` | API (Fake Repos) | 11 | PASS | Helmet headers, CORS allow-list + trailing-slash normalization, auth rate limiter (`429`), `404`/`405` Method Not Allowed, `413` payload cap, sanitized `500` errors |
| `tests/api/docs.api.test.ts` | API (Docs) | 2 | PASS | OpenAPI 3.0 spec completeness across endpoints & Swagger UI at `/api/docs` |
| `tests/integration/auth.db.api.test.ts` | DB Integration | 6 | PASS | PostgreSQL unique email constraints & simultaneous duplicate registration race (`TC02`) |
| `tests/integration/events.db.api.test.ts` | DB Integration | 15 | PASS | PostgreSQL Admin event CRUD, duplicate `code` (`409`), immutable `PUT` seats, `add-seats`, soft-delete booking cancellation |
| `tests/integration/events.search.db.api.test.ts` | DB Integration | 6 | PASS | `GET /api/events` & `/api/events/search`, multi-filter `AND`, invalid ranges (`400`), soft-delete hiding, SQLi & literal `%`/`_` search matching |
| `tests/integration/bookings.db.api.test.ts` | DB Integration | 26 | PASS | Transactional seat booking, `Idempotency-Key` replay/bounds/mismatch (`TC53`/`TC59`), overflow (`TC57`), deleted-user FK `23503 -> 401`, cancel seat `INT4` overflow rollback (`400`), `0`-paise & price snapshot (`TC55`/`TC56`), exact start boundary (`TC50`/`TC69`), owner cancel (`TC65`) |
| `tests/integration/concurrency.db.api.test.ts` | DB Concurrency | 6 | PASS | Concurrent duplicate code (`TC17`), 20-request & 200-request parallel booking bursts (`TC51`/`TC52`), parallel duplicate cancellation (`TC67`), multi-booking parallel cancel (`TC99`) |
| `tests/integration/concurrency-mixed.db.api.test.ts` | DB Concurrency | 5 | PASS | Concurrent `add-seats` + book (`TC79`), delete + book race (`TC80`), price edit + book (`TC91`), duplicate code update (`TC92`), cancel + rebook (`TC95`) |
| `tests/integration/transactions-integrity.db.test.ts` | DB Integrity | 6 | PASS | Trigger-forced PostgreSQL rollbacks (`TC54`/`TC71`), DB `CHECK` constraints (`TC97`), FK enforcement (`TC77`), reconnect durability (`TC78`/`TC98`), live deadlock retry recovery (`TC93`) |
| **Total** | **16 Suites** | **199** | **100% PASS** | **0 failed, 0 skipped** |

### 4.2 Backend Jest Code Coverage

| Directory / Scope | % Stmts | % Branch | % Funcs | % Lines |
|---|---|---|---|---|
| **All files** | **93.02%** | **77.08%** | **97.32%** | **92.94%** |
| `src` (`app.ts`) | 96.96% | 82.35% | 100% | 96.96% |
| `src/controllers` | 93.50% | 35.71% | 100% | 93.50% |
| `src/docs` (`openapi.ts`) | 100% | 100% | 100% | 100% |
| `src/errors` (`app-error.ts`) | 100% | 28.57% | 100% | 100% |
| `src/lib` | 93.54% | 96.15% | 100% | 93.10% |
| `src/middleware` | 93.22% | 89.65% | 100% | 93.10% |
| `src/repositories` | 85.62% | 69.23% | 92.30% | 85.53% |
| `src/routes` | 100% | 66.66% | 100% | 100% |
| `src/services` | 98.82% | 86.95% | 100% | 98.79% |
| `src/validators` | 92.22% | 79.31% | 95.65% | 92.17% |

---

## 5. Frontend Suite Breakdown & Coverage (`npm --prefix frontend run test:coverage`)

Run with Vitest `v3.2.7` + `@vitest/coverage-v8`: **8 test files passed, 45 tests passed (19.48 s)**.

### 5.1 Per-File Test Counts

| Test File | Tests | Status | Focus Areas |
|---|---|---|---|
| `src/utils/format.test.ts` | 6 | PASS | INR formatting, `rupeesToPaise`, date/time localization, `isEventStarted`, `canCancelBooking` |
| `src/components/ToastProvider.test.tsx` | 1 | PASS | Success/error toast rendering, manual dismiss, timed auto-dismiss |
| `src/api/client.test.ts` | 5 | PASS | Protected `401` session clearing + `stagepass:unauthorized`, `/auth/login` exclusion, non-JSON `502` `ApiError` wrapping, `60s` request timeout `408 REQUEST_TIMEOUT`, `VITE_API_BASE_URL` trailing-slash/`/api` normalization |
| `src/pages/MyBookingsPage.test.tsx` | 4 | PASS | `Cancel` button gated to `CONFIRMED` non-deleted upcoming bookings, confirmation dialog, dashboard seat refresh, synchronous double-click lock & modal focus trap |
| `src/components/EventBooking.test.tsx` | 11 | PASS | Sold-out/started button lock + reason labels, quantity bounds `1..seatsAvailable`, live totals, `Idempotency-Key`, Escape dismiss, XSS escaping (`TC82`), network error recovery (`TC87`), synchronous double-submit lock, `0`-seat modal disable, dialog focus trap/restoration |
| `src/pages/EventsDashboard.test.tsx` | 6 | PASS | Loading skeletons, empty & error retry states, URL query filter sync & range validation, live seat refresh on book, stale `409` live sync (`TC94`), clearing stale events & showing `Clear filters` on invalid URL params |
| `src/pages/AuthPages.test.tsx` | 6 | PASS | Unauthenticated redirects, Login/Register validation & server errors, register auto-login, logout cleanup (`TC96`), mid-session expired-token auto-logout |
| `src/pages/AdminDashboard.test.tsx` | 6 | PASS | Non-admin control hiding & `/admin` redirect, form validation & `409` field-level error mapping, read-only seats (`ADR-003`), add-seats validation, `ADR-002` soft-delete confirmation, synchronous double-submit locks & modal focus trap |
| **Total** | **45** | **100% PASS** | **0 failed, 0 skipped** |

### 5.2 Frontend V8 Code Coverage

| Directory / Scope | % Stmts | % Branch | % Funcs | % Lines |
|---|---|---|---|---|
| **All files** *(incl. Vite/Tailwind config & `main.tsx`)* | **88.11%** | **83.30%** | **84.67%** | **88.11%** |
| `frontend/src` (`App.tsx`, `main.tsx`) | 71.83% | 50.00% | 33.33% | 71.83% |
| `frontend/src/api` (`client.ts`) | 62.82% | 83.33% | 37.50% | 62.82% |
| `frontend/src/components` | 94.55% | 92.42% | 93.10% | 94.55% |
| `frontend/src/context` | 85.58% | 78.12% | 100% | 85.58% |
| `frontend/src/hooks` (`useDialogFocus.ts`, `useEscapeKey.ts`) | 85.86% | 83.78% | 100% | 85.86% |
| `frontend/src/pages` | 89.70% | 80.59% | 94.23% | 89.70% |
| `frontend/src/types` (`api.ts`) | 100% | 100% | 100% | 100% |
| `frontend/src/utils` (`format.ts`) | 89.04% | 86.20% | 100% | 89.04% |

---

## 6. End-to-End Playwright Suite (`npm run test:e2e`)

Executed against the live Express + isolated Neon PostgreSQL (`br-cold-fog-biofuxlr`) backend (`:4000`) and React Vite frontend (`:5173`) in real Chromium (`workers: 1`): **3 spec files, 10 tests passed (1.3 m total)**.

| Spec File | Tests | Passed | Duration | End-to-End Scenarios Verified |
|---|---|---|---|---|
| `e2e/user-booking-flow.spec.ts` | 1 | 1 | 6.4 s | **Journey 1 (`TC100`/`TC88`/`TC96`):** Register new user -> verify sold-out `DEMO-SOLDOUT-01` disabled -> logout & login -> search (`Arijit` + `CONCERT`) with URL persistence -> book tickets -> verify `CONFIRMED` in My Bookings -> cancel & confirm seats restored |
| `e2e/admin-and-responsive.spec.ts` | 1 | 1 | 26.1 s | **Journey 3 (`TC82`/`TC90`):** Admin login -> responsive overflow & mobile drawer checks (`1280x800`, `768x1024`, `375x812`) + desktop/mobile screenshots (`docs/screenshots/`) -> create XSS event safely -> edit price with read-only seats (`ADR-003`) -> add seats -> book ticket -> soft-delete via `ADR-002` modal -> verify `CANCELLED` booking history |
| `e2e/qa-adversarial.spec.ts` | 8 | 8 | ~35.7 s *(test steps)* | **Journey 2 + Adversarial QA:** (1) Over-booking refusal (`> seatsAvailable` client guard + server `409` after concurrent seat reduction); (2) Wildcard (`%%%___`) search + weird quantities (`0`, `-2`, `1.5`, `1e2`, blank); (3) Rapid double-click on Confirm Booking creates 1 booking; (4) Mid-session expired JWT triggers `401` auto-logout & `/login` redirect; (5) Two isolated Chrome browser tabs race for the last seat (winner confirms, loser hits `409` and live-syncs to `0 seats available` / disabled button); (6) Latency (`600 ms` delay) + `connectionreset` drop on `/book` recovers cleanly on Retry with 1 booking; (7) Reload, `Back`/`Forward`, and invalid URL param `Clear filters` recovery; (8) Keyboard `Enter` open, `Tab`/`Shift+Tab` trap inside `BookModal`, and `Escape` focus restoration |
| **Total** | **10** | **10** | **1.3 m total** | **0 failed, 0 skipped** |

---

## 7. Live HTTP Latency & Controlled Load Measurements

Measured against live `http://localhost:4000` backed by Neon PostgreSQL branch `qa-isolated-test` (`br-cold-fog-biofuxlr`) using synthetic event/booking probe traffic via `qa_latency_probe.mjs` (reported directly without invented pass thresholds):

- **Sequential Endpoint Timings:**
  - `POST /api/auth/login`: `2175.5 ms` *(bcrypt cost factor `12` + TLS round-trip to Neon)*
  - `POST /api/events`: `1044.9 ms`
  - `GET /api/events` (5 calls): min `93.6 ms`, median `132.6 ms`, max `216.8 ms`
  - `GET /api/events/search` (5 calls): min `116.7 ms`, median `199.3 ms`, max `213.7 ms`
  - `POST /api/events/:id/book` (single): `218.1 ms`
  - `GET /api/bookings/me`: `608.1 ms`
  - `POST /api/bookings/:id/cancel` (single): `803.3 ms`
- **Controlled Parallel Burst (`30` concurrent `POST /api/events/:id/book` requests for `10` seats):**
  - Wall-clock: `2829.1 ms` | p50: `2706.8 ms` | p95: `2818.4 ms` | max: `2819.3 ms`
  - Status distribution: **`10 × 201 Created`**, **`20 × 409 Conflict`**, **`0 × 5xx`**; verified final DB `seatsAvailable === 0`.

---

## 8. Remaining Known Gaps & Intentional Exclusions

- **Raw AI Transcripts Exported (`prompts/`):** Unedited raw Antigravity session transcripts (covering planning, implementation, QA audit, deployment, and subagent runs, redacted strictly for DB credentials, tokens/secrets, personal emails, and local paths) are committed under [`prompts/`](../prompts/README.md).
- **Automated WCAG Audit Tool Not Installed:** Keyboard navigation, modal focus traps, accessible labels, and validation announcements were tested manually and automated in Chrome/Vitest, whereas no standalone `axe-core` / Lighthouse CLI accessibility scan is installed in the repository, so full WCAG 2.1 contrast/compliance cannot be claimed from automated scans alone.
- **Pre-existing ESLint Warning:** `frontend/src/context/AuthContext.tsx:127` triggers `react-refresh/only-export-components` warning (`eslint`: `0` errors, `1` warning).
- **`backend/src/server.ts` Excluded from Jest Instrumentation:** Process entrypoint signal/port handling is excluded in `jest.config.ts` and exercised via live Playwright server startup/shutdown instead.
- **Seeded Baseline Preservation:** Seeded demo accounts (`admin@eventbooking.dev` / `user@eventbooking.dev`), past events (`DEMO-PAST-01`), and sold-out events (`DEMO-SOLDOUT-01`) remain intact; temporary `E2E-*` events created by Playwright specs are deleted automatically in test `finally` cleanup blocks.
