# Verified Test & Coverage Report

> Recorded on 2026-12-11 after completing all backend, frontend, security, concurrency, and adversarial Playwright QA changes. Every metric below is taken directly from terminal and test runner outputs in this workspace.

---

## 1. Executive Summary

| Verification Layer | Command | Suites / Files | Passed | Failed | Skipped | Key Coverage / Metric |
|---|---|---|---|---|---|---|
| **Backend (Unit + API + Security + Real PostgreSQL)** | `npm --prefix backend run test:coverage` | 16 suites | **192** | 0 | 0 | **92.89% Stmts** \| **76.51% Branch** \| **97.32% Funcs** \| **92.81% Lines** (`98.82%` services) |
| **Frontend (Vitest + RTL)** | `npm --prefix frontend run test:coverage` | 8 files | **39** | 0 | 0 | **87.6% Stmts** \| **81.51% Branch** \| **84.87% Funcs** \| **87.6% Lines** (`93.86%` components) |
| **E2E (Real Chrome via Playwright)** | `npm run test:e2e` | 3 specs | **7** | 0 | 0 | Journeys 1–3 + adversarial weird inputs, double-click, mid-session 401 expiry, and two-tab last-seat race (`1.6m`) |
| **Static Quality Gates** | `lint`, `format:check`, `typecheck`, `build` | Backend + Frontend | All pass | 0 errors | 0 | `eslint`: 0 errors (1 pre-existing warning in `AuthContext.tsx`); Prettier & `tsc --noEmit` & Vite/TS builds clean |
| **Total Automated Suite** | Backend + Frontend + E2E | **27 suites** | **238** | **0** | **0** | **100% passing across all test layers** |

---

## 2. Adversarial QA Bugs Found & Fixed via TDD

During dedicated QA testing across backend, frontend unit tests, and real-browser Chrome sessions, four real issues were uncovered, reproduced with failing (RED) tests first, committed, and fixed cleanly:

1. **Mid-Session Expired JWT Zombie State (`frontend/src/api/client.ts`, `frontend/src/context/AuthContext.tsx`)**
   - **Bug:** JWT expiry was only checked on initial page load (`loadInitialSession`). If a token expired or was invalidated mid-session and an API call returned HTTP `401`, `stagepass_token` remained in `localStorage` and the user stayed stranded on protected routes. Additionally, non-JSON error responses (e.g., HTML `502 Bad Gateway` proxy bodies) threw an unhandled `SyntaxError`.
   - **RED -> GREEN:** Added failing unit tests in [`client.test.ts`](../frontend/src/api/client.test.ts) and [`AuthPages.test.tsx`](../frontend/src/pages/AuthPages.test.tsx) (`db9133f`), then wrapped error response parsing in `try/catch` and emitted `stagepass:unauthorized` on protected `401` responses to trigger immediate `AuthProvider` logout and redirect to `/login` (`57427f2`).

2. **Rapid Synchronous Double-Submit & Stale Open-Modal Seat Sync (`frontend/src/components/BookModal.tsx`, `frontend/src/pages/EventsDashboardPage.tsx`)**
   - **Bug:** Same-frame double submits before React committed `isSubmitting = true` could invoke `bookTickets` twice, and after a `409 Conflict` background refresh dropped seat inventory to `0`, an already open `BookModal` continued displaying the stale seat snapshot until closed.
   - **RED -> GREEN:** Added failing tests in [`EventBooking.test.tsx`](../frontend/src/components/EventBooking.test.tsx) and [`EventsDashboard.test.tsx`](../frontend/src/pages/EventsDashboard.test.tsx) (`148d173`), then added a synchronous `submittingRef` guard, disabled submit/input cleanly when `seatsAvailable <= 0`, and derived live `selectedEvent` props from updated dashboard state (`d2dd0ac`).

3. **Unescaped SQL `LIKE` Wildcards in Event Search (`backend/src/repositories/prisma-event.repository.ts`)**
   - **Bug:** Searching `%` or `_` (e.g., `GET /api/events/search?name=%%%___`) via Prisma `{ contains, mode: 'insensitive' }` evaluated SQL `ILIKE` wildcards unescaped against PostgreSQL, matching all unrelated events instead of literal substrings.
   - **RED -> GREEN:** Reproduced with a failing real-PostgreSQL test in [`events.search.db.api.test.ts`](../backend/tests/integration/events.search.db.api.test.ts) (`354199b`), then updated `PrismaEventRepository.searchUpcoming` to use parameterized `strpos(LOWER(column), LOWER($term)) > 0` filters (`c2e5414`).

4. **Flaky Wildcard Substring Match in Admin E2E Selector (`e2e/admin-and-responsive.spec.ts`)**
   - **Bug:** `adminCard.getByText(/50/)` matched dynamic event codes ending in `...750` before `POST /api/events/:id/add-seats` completed and closed its modal.
   - **Fix:** Awaited modal closure (`await expect(addSeatsDialog).toBeHidden()`) and used word-boundary assertion `\b50\b` (`3b76d85`).

---

## 3. Backend Suite Breakdown & Coverage (`npm --prefix backend run test:coverage`)

Run with Jest `--runInBand --coverage` against real Neon PostgreSQL (`DATABASE_URL`): **16 suites passed, 192 tests passed (151.62 s)**.

### 3.1 Per-Suite Test Counts

| Suite File | Layer | Tests | Status | Focus Areas |
|---|---|---|---|---|
| `tests/health.api.test.ts` | API | 1 | PASS | `/api/health` readiness response |
| `tests/unit/auth.service.test.ts` | Unit | 17 | PASS | Registration, bcrypt password hashing, `USER` role enforcement, login |
| `tests/unit/auth.middleware.test.ts` | Unit | 13 | PASS | Bearer JWT parsing, signature/expiry/claims validation, `ADMIN` RBAC guard |
| `tests/unit/event.service.test.ts` | Unit | 51 | PASS | Unique uppercase code normalization, search filters, integer price/seat validation, `ADR-002`/`ADR-003` |
| `tests/unit/booking.service.test.ts` | Unit | 20 | PASS | Ticket bounds, past/sold-out rejection, immutable price snapshots, cancel ownership, idempotency pass-through |
| `tests/unit/tx-retry.test.ts` | Unit | 2 | PASS | Bounded retry logic for PostgreSQL `40P01` deadlocks / serialization failures |
| `tests/api/auth.api.test.ts` | API (Fake Repos) | 9 | PASS | Auth Zod schema rejection, generic `401`, privilege escalation guard, JSON error format |
| `tests/api/security.api.test.ts` | API (Fake Repos) | 10 | PASS | Helmet headers, CORS origin allow-list, auth rate limiter (`429`), `404`/`405` Method Not Allowed, `413` payload cap, sanitized `500` errors |
| `tests/api/docs.api.test.ts` | API (Docs) | 2 | PASS | OpenAPI 3.0 spec completeness across endpoints & Swagger UI at `/api/docs` |
| `tests/integration/auth.db.api.test.ts` | DB Integration | 6 | PASS | PostgreSQL unique email constraints & simultaneous duplicate registration race (`TC02`) |
| `tests/integration/events.db.api.test.ts` | DB Integration | 15 | PASS | PostgreSQL Admin event CRUD, duplicate `code` (`409`), immutable `PUT` seats, `add-seats`, soft-delete booking cancellation |
| `tests/integration/events.search.db.api.test.ts` | DB Integration | 6 | PASS | `GET /api/events` & `/api/events/search`, multi-filter `AND`, invalid ranges (`400`), soft-delete hiding, SQLi & literal `%`/`_` search matching |
| `tests/integration/bookings.db.api.test.ts` | DB Integration | 23 | PASS | Transactional seat booking, `Idempotency-Key` replay/mismatch (`TC53`/`TC59`), overflow (`TC57`), price tamper immunity & historical snapshots (`TC55`/`TC56`), exact start boundary (`TC50`/`TC69`), owner-only cancel (`TC65`) |
| `tests/integration/concurrency.db.api.test.ts` | DB Concurrency | 6 | PASS | Concurrent duplicate code (`TC17`), 20-request & 200-request parallel booking bursts (`TC51`/`TC52`), parallel duplicate cancellation (`TC67`), multi-booking parallel cancel (`TC99`) |
| `tests/integration/concurrency-mixed.db.api.test.ts` | DB Concurrency | 5 | PASS | Concurrent `add-seats` + book (`TC79`), soft-delete + book (`TC80`), price edit + book (`TC91`), duplicate code update (`TC92`), cancel + rebook (`TC95`) |
| `tests/integration/transactions-integrity.db.test.ts` | DB Integrity | 6 | PASS | Trigger-forced PostgreSQL rollbacks (`TC54`/`TC71`), DB `CHECK` constraints (`TC97`), FK enforcement (`TC77`), reconnect durability (`TC78`/`TC98`), live deadlock retry recovery (`TC93`) |
| **Total** | **16 Suites** | **192** | **100% PASS** | **0 failed, 0 skipped** |

### 3.2 Backend Jest Code Coverage

| Directory / Scope | % Stmts | % Branch | % Funcs | % Lines |
|---|---|---|---|---|
| **All files** | **92.89%** | **76.51%** | **97.32%** | **92.81%** |
| `src` (`app.ts`) | 96.96% | 82.35% | 100% | 96.96% |
| `src/controllers` | 93.50% | 35.71% | 100% | 93.50% |
| `src/docs` (`openapi.ts`) | 100% | 100% | 100% | 100% |
| `src/errors` (`app-error.ts`) | 100% | 28.57% | 100% | 100% |
| `src/lib` | 93.54% | 96.15% | 100% | 93.10% |
| `src/middleware` | 93.22% | 89.65% | 100% | 93.10% |
| `src/repositories` | 85.03% | 67.24% | 92.30% | 84.93% |
| `src/routes` | 100% | 66.66% | 100% | 100% |
| `src/services` | 98.82% | 86.95% | 100% | 98.79% |
| `src/validators` | 91.66% | 78.16% | 95.65% | 91.62% |

---

## 4. Frontend Suite Breakdown & Coverage (`npm --prefix frontend run test:coverage`)

Run with Vitest `v3.2.7` + `@vitest/coverage-v8`: **8 test files passed, 39 tests passed (25.78 s)**.

### 4.1 Per-File Test Counts

| Test File | Tests | Status | Focus Areas |
|---|---|---|---|
| `src/utils/format.test.ts` | 6 | PASS | INR formatting, `rupeesToPaise`, date/time localization, `isEventStarted`, `canCancelBooking` |
| `src/components/ToastProvider.test.tsx` | 1 | PASS | Success/error toast rendering, manual dismiss, timed auto-dismiss |
| `src/api/client.test.ts` | 3 | PASS | Protected `401` session clearing + `stagepass:unauthorized` emission, `/auth/login` `401` exclusion, non-JSON `502` `ApiError` wrapping |
| `src/pages/MyBookingsPage.test.tsx` | 3 | PASS | `Cancel` button gated to `CONFIRMED` non-deleted upcoming bookings, confirmation dialog, dashboard seat refresh |
| `src/components/EventBooking.test.tsx` | 10 | PASS | Sold-out/started button lock + reason labels, quantity bounds `1..seatsAvailable`, live totals, `Idempotency-Key`, Escape dismiss, XSS escaping (`TC82`), network error recovery (`TC87`), synchronous double-submit lock, `0`-seat modal button disable |
| `src/pages/EventsDashboard.test.tsx` | 5 | PASS | Loading skeletons, empty & error retry states, URL query filter sync & range validation, live seat refresh on book, stale `409` open-modal live sync (`TC94`) |
| `src/pages/AuthPages.test.tsx` | 6 | PASS | Unauthenticated redirects, Login/Register validation & server errors, register auto-login, logout cleanup (`TC96`), mid-session expired-token auto-logout |
| `src/pages/AdminDashboard.test.tsx` | 5 | PASS | Non-admin control hiding & `/admin` redirect, form validation & `409` field-level error mapping, read-only seats on edit (`ADR-003`), add-seats validation, `ADR-002` soft-delete confirmation |
| **Total** | **39** | **100% PASS** | **0 failed, 0 skipped** |

### 4.2 Frontend V8 Code Coverage

| Directory / Scope | % Stmts | % Branch | % Funcs | % Lines |
|---|---|---|---|---|
| **All files** *(incl. Vite/Tailwind config & `main.tsx`)* | **87.60%** | **81.51%** | **84.87%** | **87.60%** |
| `frontend/src` (`App.tsx`, `main.tsx`) | 71.83% | 50.00% | 33.33% | 71.83% |
| `frontend/src/api` (`client.ts`) | 59.50% | 81.81% | 35.71% | 59.50% |
| `frontend/src/components` | 93.86% | 90.00% | 93.10% | 93.86% |
| `frontend/src/context` | 85.58% | 78.12% | 100% | 85.58% |
| `frontend/src/hooks` (`useEscapeKey.ts`) | 100% | 100% | 100% | 100% |
| `frontend/src/pages` | 88.66% | 78.23% | 94.23% | 88.66% |
| `frontend/src/types` (`api.ts`) | 100% | 100% | 100% | 100% |
| `frontend/src/utils` (`format.ts`) | 89.04% | 86.20% | 100% | 89.04% |

---

## 5. End-to-End Playwright Suite (`npm run test:e2e`)

Executed against the real compiled/dev Express + Neon PostgreSQL backend (`:4000`) and React Vite frontend (`:5173`) in real Chrome (`workers: 1`): **3 spec files, 7 tests passed (1.6 m)**.

| Spec File | Tests | Passed | Duration | End-to-End Scenarios Verified |
|---|---|---|---|---|
| `e2e/user-booking-flow.spec.ts` | 1 | 1 | 6.7 s | **Journey 1 (`TC100`/`TC88`/`TC96`):** Register new user -> verify sold-out `DEMO-SOLDOUT-01` disabled -> logout & login -> search (`Arijit` + `CONCERT`) with URL persistence -> book tickets -> verify `CONFIRMED` in My Bookings -> cancel & confirm seats restored |
| `e2e/admin-and-responsive.spec.ts` | 1 | 1 | 49.1 s | **Journey 3 (`TC82`/`TC90`):** Admin login -> responsive overflow & mobile drawer checks (`1280x800`, `768x1024`, `375x812`) + screenshots -> create XSS event safely -> edit price with read-only seats (`ADR-003`) -> add seats -> book ticket -> soft-delete via `ADR-002` modal -> verify `CANCELLED` booking history |
| `e2e/qa-adversarial.spec.ts` | 5 | 5 | 24.4 s *(test steps)* | **Journey 2 + Adversarial QA:** (1) Over-booking refusal (`> seatsAvailable` client guard + server `409` after concurrent seat reduction); (2) Wildcard (`%%%___`) search + weird quantities (`0`, `-2`, `1.5`, `1e2`, blank); (3) Rapid double-click on Confirm Booking creates 1 booking; (4) Mid-session expired JWT triggers `401` auto-logout & `/login` redirect; (5) Two isolated Chrome browser tabs race for the last seat (winner confirms, loser hits `409` and live-syncs to `0 seats available` / disabled button) |
| **Total** | **7** | **7** | **1.6 m total** | **0 failed, 0 skipped** |

---

## 6. Known Intentional Trade-Offs & Exclusions

- Backend `src/server.ts` process entrypoint is excluded from Jest instrumentation (`jest.config.ts`) and verified cleanly during Playwright full-stack server startup and shutdown.
- Seeded demo accounts (`admin@eventbooking.dev` / `user@eventbooking.dev`), past events (`DEMO-PAST-01`), and sold-out events (`DEMO-SOLDOUT-01`) are left intact after E2E teardown; temporary `E2E-*` events created by Playwright specs are deleted automatically in test `finally`/cleanup steps.
