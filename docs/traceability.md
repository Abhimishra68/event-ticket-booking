# Requirements Traceability Matrix

This document maps every requirement from the Incubyte *"TDD Kata: Event Ticket Booking System"* specification and `AGENTS.md` to its Architecture Decision Record (ADR), planned automated tests, and verification status.

> **Status Legend:** `Planned` | `In Progress (RED)` | `Covered (GREEN)`

---

## 1. Authentication & Role-Based Access Control (RBAC)

| Req ID | Requirement Description | ADR | Planned Test Suite & Cases | Status |
|---|---|---|---|---|
| REQ-AUTH-01 | `POST /api/auth/register` registers a user (`name`, `email`, `password`) with bcrypt-hashed password and always assigns role `USER` (never `ADMIN`, ignoring/rejecting self-assigned role) | ADR-006 | Unit (`tests/unit/auth.service.test.ts`), HTTP API (`tests/api/auth.api.test.ts`), & PostgreSQL Integration (`tests/integration/auth.db.api.test.ts`): `201` on valid signup, ignores `"role":"ADMIN"`, `400` on invalid input; `prisma/seed.ts` seeds `ADMIN` | Covered (GREEN — unit + HTTP + PostgreSQL integration) |
| REQ-AUTH-02 | Duplicate email registration is rejected cleanly | ADR-006 | Unit (`tests/unit/auth.service.test.ts`), HTTP API (`tests/api/auth.api.test.ts`), & PostgreSQL Integration (`tests/integration/auth.db.api.test.ts`): `409 Conflict` on duplicate normalized email (including casing/whitespace variants) | Covered (GREEN — unit + HTTP + PostgreSQL integration) |
| REQ-AUTH-03 | `POST /api/auth/login` verifies credentials and returns JWT | ADR-006 | Unit (`tests/unit/auth.service.test.ts`), HTTP API (`tests/api/auth.api.test.ts`), & PostgreSQL Integration (`tests/integration/auth.db.api.test.ts`): `200` with short-lived (`1h`) signed JWT (`sub`, `email`, `role`); identical `401` on wrong password or unknown email | Covered (GREEN — unit + HTTP + PostgreSQL integration) |
| REQ-AUTH-04 | Protected endpoints reject missing/malformed/expired JWT with `401` | ADR-001, ADR-006 | Unit (`tests/unit/auth.middleware.test.ts`), HTTP API (`tests/api/auth.api.test.ts`), & PostgreSQL Integration (`tests/integration/events.db.api.test.ts`, `tests/integration/bookings.db.api.test.ts`): `401` on missing/malformed/invalid/expired JWT across auth, event, add-seats, and booking routes | Covered (GREEN — unit + HTTP + PostgreSQL integration) |
| REQ-AUTH-05 | Admin-only endpoints reject `USER` role with `403` | ADR-006 | Unit (`tests/unit/auth.middleware.test.ts`, `tests/unit/event.service.test.ts`), HTTP API (`tests/api/auth.api.test.ts`), & PostgreSQL Integration (`tests/integration/events.db.api.test.ts`, `tests/integration/events.search.db.api.test.ts`): `403` for `USER` on `POST`/`PUT`/`DELETE /api/events`, `POST /api/events/:id/add-seats`, and `?includePast=true` | Covered (GREEN — unit + HTTP + PostgreSQL integration) |
| REQ-AUTH-06 | Auth endpoints enforce rate limiting | — | HTTP API (`backend/tests/api/security.api.test.ts`): triggers `429` (`TOO_MANY_REQUESTS`) on the 31st request to `/api/auth/*` while leaving `/api/health` open | Covered (GREEN — HTTP API) |

---

## 2. Event Model & Management API

| Req ID | Requirement Description | ADR | Planned Test Suite & Cases | Status |
|---|---|---|---|---|
| REQ-EVT-01 | Event stores all 8 required fields: `id`, unique normalized `code` (trimmed, uppercase), `name`, `venue`, `category`, `startsAt` (UTC), safe `ticketPrice` (integer minor units / Decimal, never float), `seatsAvailable` (`>= 0`) | — | Unit (`tests/unit/event.service.test.ts`) & PostgreSQL Integration (`tests/integration/events.db.api.test.ts`): code/category normalization, integer paise price & seats validation (`400`), `201` on `POST /api/events` | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-EVT-02 | `POST /api/events` (Admin) creates a new event and rejects duplicate `code` with `409` (including different casing/whitespace like `" evt-1 "`) | ADR-002, ADR-006 | Unit (`tests/unit/event.service.test.ts`) & PostgreSQL Integration (`tests/integration/events.db.api.test.ts`): `409` on duplicate code (including soft-deleted events and concurrent `Promise.all` DB race) | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-EVT-03 | `GET /api/events` (Protected) lists only upcoming (`startsAt > now()` UTC), non-deleted events ordered by `startsAt ASC`; Admin `?includePast=true` lists past non-deleted events too | ADR-001, ADR-004 | Unit (`tests/unit/event.service.test.ts`) & PostgreSQL Integration (`tests/integration/events.search.db.api.test.ts`): excludes past and soft-deleted events by default (`startsAt > now()` UTC), `403` if non-admin passes `includePast=true` | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-EVT-04 | `GET /api/events/search` (Protected) searches upcoming events by `name` (partial, case-insensitive), `venue` (partial, case-insensitive), `category` (exact, case-insensitive), inclusive UTC date range (`from`/`to`, normalizing date-only `to` to end-of-day), and inclusive price range (`minPrice`/`maxPrice`), rejecting inverted ranges with `400` | ADR-005, ADR-006 | Unit (`tests/unit/event.service.test.ts`) & PostgreSQL Integration (`tests/integration/events.search.db.api.test.ts`): individual filters, combined `AND` filters, date-only UTC boundary, price bounds, `400` on invalid/inverted params, past/deleted exclusion | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-EVT-05 | `PUT /api/events/:id` (Admin) updates event metadata, normalizes `code`, rejects duplicate `code` with `409`, allows editing past events, and rejects `seatsAvailable` in payload with `400` | ADR-003, ADR-004, ADR-006 | Unit (`tests/unit/event.service.test.ts`) & PostgreSQL Integration (`tests/integration/events.db.api.test.ts`): updates future & past events, keeps own `code`, `409` on collision, `400` on `seatsAvailable`, `404` if missing/deleted | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-EVT-06 | `DELETE /api/events/:id` (Admin) soft-deletes event (`deletedAt`) and marks all `CONFIRMED` bookings for that event `CANCELLED` atomically | ADR-002 | Unit (`tests/unit/event.service.test.ts`) & PostgreSQL Integration (`tests/integration/events.db.api.test.ts`, `tests/integration/bookings.db.api.test.ts`): soft-deletes event, flips `CONFIRMED` bookings to `CANCELLED`, preserves booking history in `/api/bookings/me`, `404` on second delete | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-EVT-07 | `POST /api/events/:id/add-seats` (Admin) increases `seatsAvailable` by whole number `seats >= 1` and rejects invalid counts (`0`, negative, float, string, missing) with `400` | ADR-003, ADR-006 | Unit (`backend/tests/unit/event.service.test.ts`) & PostgreSQL Integration (`backend/tests/integration/events.db.api.test.ts`): increments seats atomically, `400` on invalid `seats` / overflow / bad UUID, `404` on missing/soft-deleted event | Covered (GREEN — unit + PostgreSQL integration) |

---

## 3. Booking, Pricing Snapshot, Cancellation & Concurrency Rules

| Req ID | Requirement Description | ADR | Planned Test Suite & Cases | Status |
|---|---|---|---|---|
| REQ-BKG-01 | `POST /api/events/:id/book` validates `tickets` is whole number `>= 1` and `<= seatsAvailable`; rejects `0`, negative, float, string, `null`, missing (`400`), or `> seatsAvailable` (`409`), leaving `seatsAvailable` completely unchanged | ADR-006 | Unit (`tests/unit/booking.service.test.ts`) & PostgreSQL Integration (`tests/integration/bookings.db.api.test.ts`): parameterized tests for `0`, `-1`, `2.5`, `"abc"`, `null`, missing, and `> seatsAvailable` verifying DB `seatsAvailable` stays unchanged | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-BKG-02 | Past events (`startsAt <= now()` UTC) and soft-deleted events cannot be booked | ADR-002, ADR-004, ADR-006 | Unit (`tests/unit/booking.service.test.ts`) & PostgreSQL Integration (`tests/integration/bookings.db.api.test.ts`): `409` for past/started event (`startsAt <= now()`), `404` for soft-deleted/missing event | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-BKG-03 | Booking stores `userId`, `eventId`, `tickets`, `unitPrice` snapshot, `totalPrice = unitPrice * tickets`, `bookedAt`, and `status = CONFIRMED`; later event price edits never mutate historical bookings | ADR-004 | Unit (`tests/unit/booking.service.test.ts`) & PostgreSQL Integration (`tests/integration/bookings.db.api.test.ts`): book at price $P_1$, admin updates event to $P_2$, assert original booking retains $P_1$ and $P_1 \times \text{tickets}$ | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-BKG-04 | **Concurrency (Booking):** Atomic conditional `UPDATE ... WHERE id = ? AND seats_available >= n AND starts_at > NOW() AND deleted_at IS NULL` prevents overselling under parallel load | [ADR-007](./decisions/ADR-007-atomic-conditional-update-for-booking-concurrency.md) | Concurrency Integration (`backend/tests/integration/concurrency.db.api.test.ts`): fire 20 concurrent 1-ticket requests and 15 concurrent 2-ticket requests for events with 5 seats; verify exact 201/409 counts, `seatsAvailable >= 0`, and confirmed tickets never exceed capacity | Covered (GREEN — Neon PostgreSQL concurrency integration) |
| REQ-BKG-05 | `GET /api/bookings/me` returns only the logged-in user's bookings with event details | ADR-002 | Unit (`backend/tests/unit/booking.service.test.ts`) & PostgreSQL Integration (`backend/tests/integration/bookings.db.api.test.ts`): returns user's own bookings newest-first with event details (including `CANCELLED` ones from deleted events), `401` unauthenticated, never leaks other users' bookings | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-BKG-06 | `POST /api/bookings/:id/cancel` allows owner only (`403` for other users/admins who don't own it), only before event starts (`409` if `startsAt <= now()`), marks `CANCELLED`, returns tickets to `seatsAvailable`, and rejects double cancel (`409`) | ADR-006 | Unit (`backend/tests/unit/booking.service.test.ts`) & PostgreSQL Integration (`backend/tests/integration/bookings.db.api.test.ts`): owner cancels before start (`200`, seats restored), non-owner USER/ADMIN gets `403`, post-start gets `409`, second cancel gets `409` without extra seats | Covered (GREEN — unit + PostgreSQL integration) |
| REQ-BKG-07 | **Concurrency (Cancellation):** Atomic `WHERE id = ? AND status = 'CONFIRMED'` prevents double refund under parallel cancel requests | — | Concurrency Integration (`backend/tests/integration/concurrency.db.api.test.ts`): fire 10 concurrent cancel requests for the same booking; verify exactly 1 succeeds (`200`), 9 return `409`, and seats are restored only once | Covered (GREEN — Neon PostgreSQL concurrency integration) |

---

## 4. Security & Error Handling Baseline

| Req ID | Requirement Description | ADR | Planned Test Suite & Cases | Status |
|---|---|---|---|---|
| REQ-SEC-01 | Centralized domain errors mapped in global error middleware to `{ error: { code, message, details? } }` with zero stack traces leaked | ADR-006 | HTTP API (`tests/api/auth.api.test.ts`, `tests/api/security.api.test.ts`): verifies `VALIDATION_ERROR` (including malformed JSON), `UNAUTHORIZED`, `FORBIDDEN`, and `CONFLICT` JSON envelopes with zero stack traces | Covered (GREEN — HTTP API) |
| REQ-SEC-02 | `helmet` security headers and strict env-driven CORS allow-list | — | HTTP API (`backend/tests/api/security.api.test.ts`): verifies `x-content-type-options`, `x-frame-options`, hidden `x-powered-by`, allowed origin credentials, and disallowed origin rejection | Covered (GREEN — HTTP API) |
| REQ-SEC-03 | Strict Zod validation on body, params (UUID/ID format), and query strings | ADR-006 | PostgreSQL Integration (`tests/integration/events.db.api.test.ts`, `tests/integration/events.search.db.api.test.ts`, `tests/integration/bookings.db.api.test.ts`): invalid UUID params, disallowed `seatsAvailable`, invalid search query params, invalid booking `tickets`, invalid `/cancel` UUID, and invalid `add-seats` counts return `400` | Covered (GREEN — all event, search, booking, cancel & add-seats routes) |

---

## 5. Frontend SPA Requirements (React + Vite + Tailwind)

| Req ID | Requirement Description | ADR | Planned Test Suite & Cases | Status |
|---|---|---|---|---|
| REQ-FE-01 | Register & Login screens with client-side validation, API error display, and authenticated routing | ADR-001, ADR-006 | Vitest/RTL (`frontend/src/pages/AuthPages.test.tsx`): validates inputs, displays server error messages, redirects after login/register, and guards protected routes | Covered (GREEN — Vitest/RTL) |
| REQ-FE-02 | Upcoming Events Dashboard displaying event details (code, name, venue, category, formatted date/time, price, seats available) | ADR-001 | Vitest/RTL (`frontend/src/pages/EventsDashboard.test.tsx`): renders fetched upcoming events, empty state, and API error states | Covered (GREEN — Vitest/RTL) |
| REQ-FE-03 | Search & Filter UI supporting `name`, `venue`, `category`, date range (`from`/`to`), and price range (`minPrice`/`maxPrice`) | ADR-005 | Vitest/RTL (`frontend/src/pages/EventsDashboard.test.tsx`): triggers `/api/events/search` with paise conversion, validates inverted ranges, and resets cleanly | Covered (GREEN — Vitest/RTL) |
| REQ-FE-04 | Book flow with ticket quantity selector; **"Book" button disabled** when `seatsAvailable === 0` (sold out) or event has already started | ADR-004 | Vitest/RTL (`frontend/src/components/EventBooking.test.tsx`, `frontend/src/pages/EventsDashboard.test.tsx`): asserts disabled state on sold-out & past events, quantity validation (`1..seatsAvailable`), live total, and seat update | Covered (GREEN — Vitest/RTL) |
| REQ-FE-05 | "My Bookings" page showing user's bookings with **"Cancel" button** shown **only** when `status === 'CONFIRMED'` and event has not started | ADR-002, ADR-006 | Vitest/RTL (`frontend/src/pages/MyBookingsPage.test.tsx`, `frontend/src/utils/format.test.ts`): shows Cancel button only on upcoming non-deleted `CONFIRMED` bookings; hides on `CANCELLED`, deleted, or past events; updates UI after cancel | Covered (GREEN — Vitest/RTL) |
| REQ-FE-06 | Admin UI (accessible/visible only to `ADMIN` role) to create, edit (read-only seats), delete events, and add seats | ADR-002, ADR-003, ADR-004 | Vitest/RTL (`frontend/src/pages/AdminDashboard.test.tsx`): hidden/blocked for `USER`; admin can create, update with read-only seats, soft-delete with cancelled count, add seats, and toggle past events (`?includePast=true`) | Covered (GREEN — Vitest/RTL) |
| REQ-FE-07 | Responsive layout (mobile, tablet, desktop) and accessible semantic controls | — | Playwright E2E (`e2e/responsive.spec.ts`): verifies desktop & mobile viewports, accessible labels/roles, and captures README screenshots | Planned |

---

## 6. End-to-End (Playwright) Full-Stack Journeys

| Req ID | Requirement Description | ADR | Planned Test Suite & Cases | Status |
|---|---|---|---|---|
| REQ-E2E-01 | User registers, logs in, browses upcoming events, filters search results, books tickets, verifies reduced seats, views "My Bookings", and cancels booking with seats restored | ADR-001, ADR-005, ADR-006 | Playwright (`e2e/user-booking-flow.spec.ts`): full browser flow against live Express + PostgreSQL + Vite SPA | Planned |
| REQ-E2E-02 | Admin logs in, creates event, updates details, adds seats, verifies changes as user, and deletes event confirming user's booking transitions to `CANCELLED` | ADR-002, ADR-003, ADR-004 | Playwright (`e2e/admin-event-lifecycle.spec.ts`): full admin CRUD + user booking impact flow | Planned |
