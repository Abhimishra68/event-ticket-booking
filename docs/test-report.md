# Automated Test & Verification Report

This report summarizes verified automated quality, security, concurrency, ACID database integrity, frontend UI, and real-browser end-to-end results for **StagePass — Event Ticket Booking System**.

For the complete `TC01`–`TC100` scenario mapping across modular test suites, see [`docs/adversarial-test-matrix.md`](./adversarial-test-matrix.md) and [`docs/traceability.md`](./traceability.md).

---

## 1. Execution Summary

| Layer | Runner & Scope | Suites / Files | Result | Duration |
|---|---|---|---|---|
| **Linting (Backend)** | `npm --prefix backend run lint` (`eslint .`) | `backend/` | **0 errors, 0 warnings** | — |
| **Linting (Frontend)** | `npm --prefix frontend run lint` (`eslint .`) | `frontend/` | **0 errors**, 1 pre-existing warning (`AuthContext.tsx:109` Fast Refresh hook export) | — |
| **Formatting** | `format:check` (`prettier --check`) | `backend/` & `frontend/` | **Passed** (`100%` formatted) | — |
| **Typechecking** | `npm run typecheck` (`tsc --noEmit`) | `backend/` & `frontend/` | **Passed** | — |
| **Backend Unit, Security, ACID & Concurrency** | `npm --prefix backend run test:coverage` (`jest --runInBand --coverage`) against Neon PostgreSQL | **16 suites** | **191 / 191 tests passed** | `179.545 s` |
| **Frontend Component & Page Suites** | `npm --prefix frontend test` (`vitest run`) | **7 test files** | **33 / 33 tests passed** | `27.97 s` |
| **Playwright End-to-End (Real Chrome)** | `npm run test:e2e` (`playwright test`) against live API + PostgreSQL + Vite SPA | **2 spec files** | **2 / 2 E2E flows passed** | `1.1 m` |
| **Production Build** | `npm run build` (`tsc -p tsconfig.build.json` + `tsc --noEmit && vite build`) | `backend/` & `frontend/` | **Passed** (`index-DLpcN_WU.js` `244.09 kB`) | `13.08 s` |

---

## 2. Backend Jest Suites Breakdown (`16 Suites, 191 Tests Passed`)

### Unit & Fast HTTP Suites (9 Suites)
- `backend/tests/unit/auth.service.test.ts` — Registration validation (`TC04`–`TC06`), bcrypt hashing, forced `USER` role (`TC03`), constant-time login comparison (`TC08`).
- `backend/tests/unit/auth.middleware.test.ts` — JWT signature, payload tampering (`TC09`), expired token (`TC10`), missing/malformed claims (`sub`, `email`, role, `alg: none` — `TC12`), RBAC `requireRole`.
- `backend/tests/unit/event.service.test.ts` — Event normalization, UTC upcoming/past clock boundaries (`ADR-001`, `ADR-004`), search semantics (`ADR-005`), immutable seats on `PUT` (`ADR-003`), soft-delete (`ADR-002`), `add-seats` bounds & `MAX_PG_INT` guard.
- `backend/tests/unit/booking.service.test.ts` — Ticket integer bounds (`TC42`–`TC48`), exact start boundaries (`TC50`, `TC69`), price snapshots (`TC55`), client price manipulation rejection (`TC56`), extreme quantity guards (`TC57`), `Idempotency-Key` deduplication (`TC53`, `TC59`), cancellation & ownership rules (`TC64`–`TC72`).
- `backend/tests/unit/tx-retry.test.ts` — Bounded retry behavior (`maxAttempts: 3`) for transient `40P01` / `P2034` deadlocks and immediate fail-fast on domain conflicts (`TC93`).
- `backend/tests/health.api.test.ts` — `GET /api/health` readiness payload.
- `backend/tests/api/auth.api.test.ts` — Full HTTP registration/login contract, JWT RBAC middleware, and production `JWT_SECRET` startup guard.
- `backend/tests/api/docs.api.test.ts` — Swagger UI HTML/assets (`/api/docs/`) and OpenAPI 3.0 spec (`/api/docs.json`).
- `backend/tests/api/security.api.test.ts` — `helmet` headers, env-driven CORS allow-list, auth rate limit (`429 TOO_MANY_REQUESTS`), uniform error envelope across `400`/`404`/`405` (`TC84`)/`413` (`TC83`)/`500` (`TC85`) with zero leaked stack traces or DB credentials.

### Real Neon PostgreSQL Integration, ACID Rollback & Concurrency Suites (7 Suites)
- `backend/tests/integration/auth.db.api.test.ts` — PostgreSQL registration/login persistence, concurrent duplicate registration race (`TC02`), SQL injection safety (`TC81`).
- `backend/tests/integration/events.db.api.test.ts` — Admin CRUD against PostgreSQL, concurrent duplicate event code race (`TC17`), `add-seats` to sold-out events (`TC63`), non-admin mutation guards (`TC23`, `TC27`), soft-delete booking transitions (`TC26`), SQL injection safety (`TC81`).
- `backend/tests/integration/events.search.db.api.test.ts` — Full upcoming listing & `AND`-combined filter search (`TC29`–`TC40`), empty results (`TC39`), deleted-event exclusion (`TC40`), SQL injection search immunity (`TC81`).
- `backend/tests/integration/bookings.db.api.test.ts` — Exact seat-to-zero booking (`TC47`–`TC48`), `Idempotency-Key` double-click & network retry deduplication (`TC53`, `TC59`), `INT4` `22003` overflow guard (`TC57`), exact start boundaries (`TC50`, `TC69`), historical snapshot preservation (`TC55`), cross-user isolation (`TC74`), post-soft-delete cancel policy (`TC72`).
- `backend/tests/integration/transactions-integrity.db.test.ts` — Direct SQL `CHECK` & `UNIQUE` bypass rejections (`TC97`), foreign-key enforcement (`TC77`), forced PostgreSQL `BEFORE INSERT` / `BEFORE UPDATE` trigger transaction rollbacks (`TC54`, `TC71`), connection restart durability (`TC78`, `TC98`), deadlock retry recovery (`TC93`).
- `backend/tests/integration/concurrency.db.api.test.ts` — Last-seat contention (`TC51`), **200 simultaneous 1-ticket requests for 100 seats (`TC52`)**, 20-request & 15-request oversell prevention bursts, 10-way concurrent cancel (`TC67`), and parallel multi-booking cancellations (`TC99`).
- `backend/tests/integration/concurrency-mixed.db.api.test.ts` — Concurrent `add-seats` + `book` (`TC79`), concurrent `delete` + `book` (`TC80`), concurrent price edit + `book` (`TC91`), concurrent conflicting `PUT` code updates (`TC92`), and concurrent `cancel` + `book` (`TC95`).

---

## 3. Backend Jest Code Coverage (`backend/src/**/*.ts`, excluding `server.ts`)

| Module | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| **All files** | **92.89%** | **76.51%** | **97.32%** | **92.81%** |
| `src/app.ts` | 96.96% | 82.35% | 100% | 96.96% |
| `src/controllers` | 93.50% | 35.71% | 100% | 93.50% |
| `src/docs/openapi.ts` | 100% | 100% | 100% | 100% |
| `src/errors/app-error.ts` | 100% | 28.57% | 100% | 100% |
| `src/lib` (`prisma.ts`, `tx-retry.ts`) | 93.54% | 96.15% | 100% | 93.10% |
| `src/middleware` | 93.22% | 89.65% | 100% | 93.10% |
| `src/repositories` | 85.03% | 67.24% | 92.30% | 84.93% |
| `src/routes` | 100% | 66.66% | 100% | 100% |
| `src/services` | **98.82%** | **86.95%** | **100%** | **98.79%** |
| `src/validators` | 91.66% | 78.16% | 95.65% | 91.62% |

---

## 4. Frontend Vitest (`7 Files, 33 Tests`) & Playwright E2E (`2/2 Flows`)

- **Frontend Vitest (`npm --prefix frontend test`):**
  - `utils/format.test.ts` (`6 tests`), `ToastProvider.test.tsx` (`1 test`), `MyBookingsPage.test.tsx` (`3 tests`), `EventBooking.test.tsx` (`8 tests` — bounds, live total, Escape key, `!mt-0` modal backdrop, XSS DOM escaping `TC82`, network error alert `TC87`, `Idempotency-Key` reuse/rotation), `EventsDashboard.test.tsx` (`5 tests` — skeletons, Retry, URL filter sync, seat refresh, `TC94` stale 409 refresh), `AuthPages.test.tsx` (`5 tests` — redirects, validation, signup, `TC96` logout cleanup), `AdminDashboard.test.tsx` (`5 tests` — RBAC redirect, inline `409` code errors, read-only seats, ADR-002 delete modal).
- **Playwright Browser E2E (`npm run test:e2e`):**
  - `e2e/user-booking-flow.spec.ts` (`TC100`, `TC88`, `TC96`): full signup, logout/login, sold-out UI verification, URL-persisted search reload, multi-ticket booking + live total verification, My Bookings inspection, cancel confirmation dialog, and dashboard seat restoration.
  - `e2e/admin-and-responsive.spec.ts` (`REQ-E2E-02`, `TC82`, `TC90`): admin create with XSS payload (`window.__xssFired === undefined` in real Chrome), edit metadata with read-only seats, `add-seats`, user booking + ADR-002 soft-delete cancellation verification, plus multi-viewport (`1280x800`, `768x1024`, `375x812`) zero-overflow checks across `/`, `/bookings`, and `/admin`.
