# Complete Adversarial Test Coverage Matrix (TC01 – TC100)

Instead of putting all 100 test scenarios into a single monolithic file, this project organizes adversarial test coverage cleanly across modular suites by architectural layer:

| Layer | Suite File(s) | Responsibility |
|---|---|---|
| **Backend Unit** | `backend/tests/unit/auth.service.test.ts`<br>`backend/tests/unit/auth.middleware.test.ts`<br>`backend/tests/unit/event.service.test.ts`<br>`backend/tests/unit/booking.service.test.ts`<br>`backend/tests/unit/tx-retry.test.ts` | Pure business rules, JWT tampering/claims, validation, deterministic clock boundaries, bounded deadlock retry |
| **Backend HTTP / Security** | `backend/tests/health.api.test.ts`<br>`backend/tests/api/auth.api.test.ts`<br>`backend/tests/api/security.api.test.ts`<br>`backend/tests/api/docs.api.test.ts` | Helmet, CORS allow-list, `/api/auth/*` rate limiting, `400`/`404`/`405`/`413`/`500` error envelope, OpenAPI `/api/docs` |
| **Backend PostgreSQL DB Integration** | `backend/tests/integration/auth.db.api.test.ts`<br>`backend/tests/integration/events.db.api.test.ts`<br>`backend/tests/integration/events.search.db.api.test.ts`<br>`backend/tests/integration/bookings.db.api.test.ts` | End-to-end API + Prisma + Neon PostgreSQL behavior, SQLi safety, `Idempotency-Key`, booking snapshots, soft-delete history |
| **ACID Rollbacks & DB Integrity** | `backend/tests/integration/transactions-integrity.db.test.ts` | Direct SQL `CHECK`/`UNIQUE`/`FK` bypass tests (**TC97**, **TC77**), real PG trigger transaction rollbacks (**TC54**, **TC71**), app restart persistence (**TC78**, **TC98**), deadlock retry recovery (**TC93**) |
| **Seat & Booking Concurrency** | `backend/tests/integration/concurrency.db.api.test.ts` | Last-seat races (**TC51**), 200-request burst (**TC52**), parallel duplicate cancel (**TC67**), multi-booking parallel cancel (**TC99**) |
| **Mixed Admin vs User Concurrency** | `backend/tests/integration/concurrency-mixed.db.api.test.ts` | Concurrent add-seats + book (**TC79**), delete + book race (**TC80**), price update + book race (**TC91**), concurrent code collision (**TC92**), cancel + rebook race (**TC95**) |
| **Frontend Vitest / RTL** | `frontend/src/api/client.test.ts`<br>`frontend/src/utils/format.test.ts`<br>`frontend/src/components/ToastProvider.test.tsx`<br>`frontend/src/components/EventBooking.test.tsx`<br>`frontend/src/pages/AuthPages.test.tsx`<br>`frontend/src/pages/EventsDashboard.test.tsx`<br>`frontend/src/pages/MyBookingsPage.test.tsx`<br>`frontend/src/pages/AdminDashboard.test.tsx` | Request timeouts & `401` logout, form validation, URL filter sync & invalid-URL clearing, modal focus traps & double-submit locks, XSS JSX escaping (**TC82**), network failure alerts (**TC87**), sold-out/past UI (**TC88**, **TC89**), stale seat `409` refresh (**TC94**), logout session clear (**TC96**), admin RBAC |
| **Browser E2E (Playwright)** | `e2e/user-booking-flow.spec.ts`<br>`e2e/admin-and-responsive.spec.ts`<br>`e2e/qa-adversarial.spec.ts` | Live Chromium full booking lifecycle (**TC100**), real DOM XSS non-execution (**TC82**), multi-viewport responsiveness (**TC90**), admin CRUD & soft-delete impact, network-drop retry recovery, Back/Forward/Refresh URL sync, & modal keyboard focus trap |

---

## 1. User Registration & Authentication (TC01 – TC12)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC01** | Valid user registration | `auth.service.test.ts`, `auth.api.test.ts`, `auth.db.api.test.ts` | `201`, bcrypt hash, `USER` role, `passwordHash` omitted |
| **TC02** | Duplicate email (incl. simultaneous requests) | `auth.service.test.ts`, `auth.db.api.test.ts` (`TC02 – enforces PostgreSQL email uniqueness under simultaneous...`) | Sequential & concurrent `Promise.all` yield `[201, 409]`, single DB row |
| **TC03** | Admin privilege escalation | `auth.service.test.ts`, `auth.api.test.ts`, `auth.db.api.test.ts` | `"role": "ADMIN"` ignored; created strictly with `USER` role |
| **TC04** | Missing registration fields | `auth.service.test.ts` (`TC04`), `auth.api.test.ts` | `400 VALIDATION_ERROR` for missing `name`, `email`, or `password` |
| **TC05** | Invalid email format (`abc`, `abc@`, `abc.com`) | `auth.service.test.ts` (`TC05`) | `400 VALIDATION_ERROR`, no user persisted |
| **TC06** | Weak / empty password | `auth.service.test.ts` (`TC06`), `auth.db.api.test.ts` | `400 VALIDATION_ERROR` on empty/short/missing digit or letter |
| **TC07** | Valid login | `auth.service.test.ts`, `auth.api.test.ts`, `auth.db.api.test.ts` | `200`, signed HS256 JWT (`1h`) + public user DTO |
| **TC08** | Invalid login | `auth.service.test.ts`, `auth.api.test.ts`, `auth.db.api.test.ts` | Identical `401` message `"Invalid email or password"` for unknown email or wrong password |
| **TC09** | JWT tampering | `auth.middleware.test.ts` (`TC09 – JWT payload claims are tampered`), `auth.api.test.ts` | `401` on modified payload or wrong signature |
| **TC10** | Expired JWT | `auth.middleware.test.ts`, `auth.api.test.ts` | `401 UnauthorizedError` |
| **TC11** | Missing JWT | `auth.middleware.test.ts`, `auth.api.test.ts`, `events.db.api.test.ts`, `bookings.db.api.test.ts` | `401 Unauthorized` across protected endpoints |
| **TC12** | Invalid JWT claims (`sub`, `email`, role, `alg:none`) | `auth.middleware.test.ts` (`TC12`) | `401` on missing `sub`, missing `email`, `SUPERADMIN`, or `alg=none` |

---

## 2. Event Management (TC13 – TC28)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC13** | Valid event creation | `event.service.test.ts`, `events.db.api.test.ts` | `201`, normalized trimmed uppercase `code`, category, UTC date, paise price |
| **TC14** | Normal user creates event | `events.db.api.test.ts` | `403 FORBIDDEN`, zero events inserted |
| **TC15** | Unauthenticated event creation | `events.db.api.test.ts` | `401 UNAUTHORIZED` |
| **TC16** | Duplicate event code | `event.service.test.ts`, `events.db.api.test.ts` | `409 CONFLICT`, original event preserved intact |
| **TC17** | Concurrent duplicate event creation | `events.db.api.test.ts` (`enforces DB unique constraint on concurrent duplicate...`) | `[201, 409]`, single DB row via `events_code_key` |
| **TC18** | Invalid / incomplete event details | `event.service.test.ts`, `events.db.api.test.ts` | `400 VALIDATION_ERROR` on missing required fields or unsupported category |
| **TC19** | Negative ticket price | `event.service.test.ts`, `events.db.api.test.ts` | `400 VALIDATION_ERROR` |
| **TC20** | Negative / decimal seat count | `event.service.test.ts`, `events.db.api.test.ts` | Rejects negative & decimal (`400`); allows `>= 0` per `AGENTS.md` §2.3 |
| **TC21** | Event in the past | `event.service.test.ts`, `events.db.api.test.ts`, `ADR-004` | Archival creation allowed for Admins per ADR-004 (`?includePast=true`), excluded from `/api/events` & `/search`, rejected `409` on book |
| **TC22** | Admin updates event without corrupting bookings | `event.service.test.ts`, `events.db.api.test.ts` (`TC22...`) | `200` updated metadata; attached bookings retain original price & status |
| **TC23** | Normal user updates event | `events.db.api.test.ts` (`TC23...`) | `403 FORBIDDEN`, DB event unchanged |
| **TC24** | Duplicate code during event update | `event.service.test.ts`, `events.db.api.test.ts` | `409 CONFLICT` |
| **TC25** | Seat manipulation via `PUT` | `event.service.test.ts`, `events.db.api.test.ts`, `ADR-003` | `400 VALIDATION_ERROR` (`seatsAvailable` disallowed in `PUT`) |
| **TC26** | Event deletion (soft-delete policy) | `event.service.test.ts`, `events.db.api.test.ts`, `ADR-002` | Soft-deletes event, marks confirmed bookings `CANCELLED`, keeps history |
| **TC27** | Normal user deletes event | `events.db.api.test.ts` (`TC27...`) | `403 FORBIDDEN`, DB event & bookings untouched |
| **TC28** | Nonexistent event (`PUT`/`DELETE`/`add-seats`/`book`) | `events.db.api.test.ts`, `bookings.db.api.test.ts` | `404 NOT_FOUND` on valid missing UUID (`400` on invalid UUID), existing records untouched |

---

## 3. Event Listing & Search (TC29 – TC40)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC29** | Upcoming events listing | `event.service.test.ts`, `events.search.db.api.test.ts` | Returns `startsAt > now()` sorted `ASC`, excludes past events |
| **TC30** | Unauthenticated event listing | `events.search.db.api.test.ts` | `401 UNAUTHORIZED` per `ADR-001` |
| **TC31** | Search by event name | `event.service.test.ts`, `events.search.db.api.test.ts` | Partial `name` match (`CONTAINS`) |
| **TC32** | Case-insensitive search | `event.service.test.ts`, `events.search.db.api.test.ts` | Mixed-case `name`, `venue`, `category` work cleanly |
| **TC33** | Search by venue | `event.service.test.ts`, `events.search.db.api.test.ts` | Partial case-insensitive `venue` match |
| **TC34** | Search by category | `event.service.test.ts`, `events.search.db.api.test.ts` | Exact case-insensitive `category` match |
| **TC35** | Search by date range | `event.service.test.ts`, `events.search.db.api.test.ts` | Inclusive UTC `from`/`to` (date-only `to` normalized to `23:59:59.999Z`) |
| **TC36** | Search by price range | `event.service.test.ts`, `events.search.db.api.test.ts` | Inclusive integer paise `minPrice`/`maxPrice` |
| **TC37** | Combined search filters | `event.service.test.ts`, `events.search.db.api.test.ts` | Logical `AND` across all filter params |
| **TC38** | Invalid search range | `event.service.test.ts`, `events.search.db.api.test.ts` | `400` on `from > to`, `minPrice > maxPrice`, negative/decimal/bad dates |
| **TC39** | Empty search results | `events.search.db.api.test.ts` (`TC39...`) | `200 []`, no 500 error |
| **TC40** | Deleted event search | `event.service.test.ts`, `events.search.db.api.test.ts` (`TC40...`) | Soft-deleted events excluded even when queried directly by exact title |

---

## 4. Ticket Booking & Inventory Management (TC41 – TC59)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC41** | Valid ticket booking | `booking.service.test.ts`, `bookings.db.api.test.ts` | `201 CONFIRMED`, accurate `totalPricePaise`, atomic seat deduction |
| **TC42** | Booking zero tickets | `booking.service.test.ts`, `bookings.db.api.test.ts` | `400 VALIDATION_ERROR`, DB seats unchanged |
| **TC43** | Booking negative tickets | `booking.service.test.ts`, `bookings.db.api.test.ts` | `400 VALIDATION_ERROR`, seats never increased |
| **TC44** | Booking fractional tickets (`1.5`/`2.5`) | `booking.service.test.ts`, `bookings.db.api.test.ts` | `400 VALIDATION_ERROR` |
| **TC45** | Booking with missing quantity | `booking.service.test.ts`, `bookings.db.api.test.ts` | `400 VALIDATION_ERROR` |
| **TC46** | Booking more tickets than available | `booking.service.test.ts`, `bookings.db.api.test.ts` | `409 CONFLICT`, DB seats untouched |
| **TC47** | Booking exact available seats (`5` -> `0`) | `bookings.db.api.test.ts` (`TC47/TC48...`) | `201`, seats decrease to exact `0` |
| **TC48** | Booking sold-out event (`0` seats) | `booking.service.test.ts`, `bookings.db.api.test.ts` | `409 CONFLICT`, zero bookings created |
| **TC49** | Booking past event | `booking.service.test.ts`, `bookings.db.api.test.ts` | `409 CONFLICT`, seats unchanged |
| **TC50** | Booking exact `startsAt === now` timestamp | `booking.service.test.ts`, `bookings.db.api.test.ts` (`TC50/TC69`) | `409 CONFLICT` under strict SQL `starts_at > now` check |
| **TC51** | **Concurrent last-seat booking (2 left)** | `concurrency.db.api.test.ts` (`TC51...`) | Exact `[201, 409]`, final seats `0`, 1 confirmed booking |
| **TC52** | High-concurrency burst (`100` seats / `200` reqs) | `concurrency.db.api.test.ts` (`TC52...`) | Single-statement atomic CTE yields `100 × 201`, `100 × 409`, `0` seats left |
| **TC53** | Double-click booking (`Idempotency-Key`) | `booking.service.test.ts`, `bookings.db.api.test.ts`, `EventBooking.test.tsx` | Parallel requests with same `Idempotency-Key` return single booking ID, seats deducted once |
| **TC54** | **Booking transaction rollback** | `transactions-integrity.db.test.ts` (`TC54...`) | PostgreSQL `BEFORE INSERT` trigger aborts after `UPDATE events` -> full rollback, 0 bookings, seats restored |
| **TC55** | **Booking price snapshot immutability** | `booking.service.test.ts`, `bookings.db.api.test.ts` | Original booking preserves historical unit/total prices across later admin price edits |
| **TC56** | Frontend price manipulation ignored | `booking.service.test.ts`, `bookings.db.api.test.ts` | Spoofed body `unitPricePaise`/`totalPricePaise` ignored; DB price authoritative |
| **TC57** | Large quantity (`999999999999`) & `INT4` overflow | `booking.service.test.ts`, `bookings.db.api.test.ts` | `400 VALIDATION_ERROR` + `22003` overflow guard rolling back seat update cleanly |
| **TC58** | Unauthenticated booking request | `bookings.db.api.test.ts` | `401 UNAUTHORIZED`, inventory untouched |
| **TC59** | Booking retry after network timeout | `booking.service.test.ts`, `bookings.db.api.test.ts`, `BookModal.tsx` | Retrying with same `Idempotency-Key` returns original booking cleanly without double debit |

---

## 5. Adding Seats & Cancellation (TC60 – TC72)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC60** | Admin adds seats (`+50`) | `event.service.test.ts`, `events.db.api.test.ts` | `200`, atomic increment by exact amount |
| **TC61** | Normal user adds seats | `events.db.api.test.ts` | `403 FORBIDDEN`, inventory unchanged |
| **TC62** | Invalid seat addition (`0`, negative, decimal) | `event.service.test.ts`, `events.db.api.test.ts` | `400 VALIDATION_ERROR`, inventory unchanged |
| **TC63** | Adding seats to sold-out event (`0 -> 50`) | `events.db.api.test.ts` (`TC63...`) | Inventory becomes `50`, historical bookings remain untouched |
| **TC64** | Valid cancellation | `booking.service.test.ts`, `bookings.db.api.test.ts` | `200 CANCELLED`, exact tickets returned to `seatsAvailable` |
| **TC65** | **Cancellation by another user** | `booking.service.test.ts`, `bookings.db.api.test.ts` | `403 FORBIDDEN` (other `USER` & non-owner `ADMIN`), booking/seats preserved |
| **TC66** | Duplicate cancellation | `booking.service.test.ts`, `bookings.db.api.test.ts` | First `200`, second `409 CONFLICT`, seats restored once |
| **TC67** | **Concurrent duplicate cancellation** | `concurrency.db.api.test.ts` (`10` parallel cancels) | Exact `1 × 200`, `9 × 409`, seats restored strictly once |
| **TC68** | Cancellation after event starts | `booking.service.test.ts`, `bookings.db.api.test.ts` | `409 CONFLICT`, booking remains `CONFIRMED` |
| **TC69** | Cancellation exact `startsAt === now` boundary | `booking.service.test.ts`, `bookings.db.api.test.ts` (`TC50/TC69`) | `409 CONFLICT` under strict SQL `e.starts_at > now` check |
| **TC70** | Cancellation of nonexistent booking | `booking.service.test.ts`, `bookings.db.api.test.ts` | `404 NOT_FOUND` |
| **TC71** | **Cancellation transaction rollback** | `transactions-integrity.db.test.ts` (`TC71...`) | PostgreSQL `BEFORE UPDATE ON events` trigger aborts after `UPDATE bookings` -> full rollback (`status` remains `CONFIRMED`, seats unchanged) |
| **TC72** | Cancellation after event soft-deletion | `bookings.db.api.test.ts` (`TC72...`) | `409 CONFLICT` per `ADR-002`, seats not inflated, history intact |

---

## 6. Booking History & Database Integrity (TC73 – TC80)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC73** | View personal bookings (`GET /api/bookings/me`) | `booking.service.test.ts`, `bookings.db.api.test.ts` | Returns logged-in user's bookings with event metadata |
| **TC74** | Booking history isolation | `bookings.db.api.test.ts` (`TC74...`) | Rejects cross-user leaks even when `?userId=<other>` query param is spoofed |
| **TC75** | Booking history after cancellation | `bookings.db.api.test.ts` (`TC75...`) | Cancelled booking stays visible in `/api/bookings/me` marked `CANCELLED` |
| **TC76** | Booking history after event deletion | `bookings.db.api.test.ts` (`ADR-002`) | Soft-deleted event's bookings stay in `/api/bookings/me` with original totals & `CANCELLED` status |
| **TC77** | Foreign-key integrity | `transactions-integrity.db.test.ts` (`TC77...`) | PostgreSQL `23503` blocks invalid `user_id` or `event_id` |
| **TC78** | Database / app restart persistence | `transactions-integrity.db.test.ts` (`TC78/TC98`) | Data survives `disconnectPrisma()` and fresh `createApp()` boot |
| **TC79** | Simultaneous seat addition & booking | `concurrency-mixed.db.api.test.ts` (`TC79...`) | Exact inventory conservation (`initial + added - confirmedBooked`) |
| **TC80** | **Event deletion racing against booking** | `concurrency-mixed.db.api.test.ts` (`TC80...`) | `deletedAt IS NOT NULL` guarantees `0` orphaned `CONFIRMED` bookings |

---

## 7. API Reliability, Frontend & Security (TC81 – TC90)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC81** | SQL injection resistance | `auth.db.api.test.ts`, `events.db.api.test.ts`, `events.search.db.api.test.ts` | Parametrized Prisma/SQL treats payloads literally, tables untouched |
| **TC82** | Cross-site scripting (XSS) resistance | `EventBooking.test.tsx`, `e2e/admin-and-responsive.spec.ts` | React JSX escapes scripts; real Chrome DOM verifies `window.__xssFired === undefined` |
| **TC83** | Excessive request payload & max lengths | `security.api.test.ts` (`TC83...`) | `413 PAYLOAD_TOO_LARGE` (`>100kb`) and `400 VALIDATION_ERROR` on oversized strings |
| **TC84** | Unexpected HTTP method (`405`) | `security.api.test.ts` (`TC84...`) | `405 METHOD_NOT_ALLOWED` + `Allow` header on known route paths; `404` on unknown paths |
| **TC85** | Controlled server error handling (`500`) | `security.api.test.ts`, `transactions-integrity.db.test.ts` | Uniform `INTERNAL_ERROR` JSON without DB URLs, credentials, or stack traces |
| **TC86** | Frontend loading state | `EventsDashboard.test.tsx`, `MyBookingsPage.test.tsx`, `AdminDashboard.test.tsx` | Accessible loading skeletons rendered before resolution; no false empty state |
| **TC87** | Frontend API failure on booking | `EventBooking.test.tsx` (`TC87...`) | Network error renders error alert & toast; never shows confirmed state |
| **TC88** | Sold-out event UI + backend guard | `EventBooking.test.tsx`, `EventsDashboard.test.tsx`, `bookings.db.api.test.ts`, `e2e/user-booking-flow.spec.ts` | `Book` button disabled with `"Sold out"` label + backend `409` guard |
| **TC89** | Past event UI + backend guard | `EventBooking.test.tsx`, `bookings.db.api.test.ts` | `Book` button disabled with `"already started"` label + backend `409` guard |
| **TC90** | Responsive layout (desktop/tablet/mobile) | `e2e/admin-and-responsive.spec.ts` (`1280x800`, `768x1024`, `375x812`) | Zero horizontal overflow across `/`, `/bookings`, `/admin`; mobile drawer Escape support |

---

## 8. Advanced Concurrency & Reliability (TC91 – TC100)

| ID | Scenario | Primary Test Location | Verified Behavior / Notes |
|---|---|---|---|
| **TC91** | Concurrent price update & booking | `concurrency-mixed.db.api.test.ts` (`TC91...`) | Atomic price snapshot (`P1` or `P2`, never torn read; `total === unit * tickets`) |
| **TC92** | Concurrent event-code updates | `concurrency-mixed.db.api.test.ts` (`TC92...`) | Two simultaneous conflicting `PUT`s resolve cleanly as `[200, 409]` |
| **TC93** | Database deadlock bounded retry | `tx-retry.test.ts`, `transactions-integrity.db.test.ts` (`TC93...`) | Retries `40P01`/`P2034` up to `maxAttempts=3` cleanly without duplicate bookings |
| **TC94** | Stale frontend inventory handling | `EventsDashboard.test.tsx` (`TC94...`), `BookModal.tsx` | Server rejects stale request (`409`), UI displays error & refreshes dashboard seats |
| **TC95** | Concurrent cancellation & rebooking | `concurrency-mixed.db.api.test.ts` (`TC95...`) | Conservation holds cleanly: `seatsAvailable + SUM(CONFIRMED tickets) === capacity` |
| **TC96** | Repeated booking behavior after logout | `AuthPages.test.tsx` (`TC96...`), `e2e/user-booking-flow.spec.ts`, `README.md` §6 | Frontend clears JWT & redirects to `/login`; stateless backend enforces `1h` expiry per documented trade-off |
| **TC97** | Database constraint bypass | `transactions-integrity.db.test.ts` (`TC97...`), `20261211180000_add_db_check_constraints` | PostgreSQL `CHECK` & `UNIQUE` constraints block invalid raw SQL writes directly |
| **TC98** | App/transaction interruption recovery | `transactions-integrity.db.test.ts` (`TC54`, `TC78/TC98`) | Aborted transactions roll back; fresh `createApp()` sees consistent DB state |
| **TC99** | Multiple simultaneous cancellations | `concurrency.db.api.test.ts` (`TC99...`) | Parallel cancels across 4 bookings restore exact sum `+10` without lost updates |
| **TC100** | Full end-to-end booking lifecycle | `e2e/user-booking-flow.spec.ts` | Live Chromium E2E: register -> search -> book -> verify seats -> My Bookings -> cancel -> seats restored |
