# StagePass — Event Ticket Booking System

Full-stack **Event Ticket Booking System** built using strict **Red → Green → Refactor TDD**, layered Clean Architecture, concurrency-safe PostgreSQL transactions, and a responsive React + TypeScript + Tailwind CSS interface.

- **Live Frontend (Vercel):** https://event-ticket-booking-dusky.vercel.app
- **Live API & Swagger Docs (Render):** https://stagepass-api-4jwx.onrender.com/api/docs/ ([Health check](https://stagepass-api-4jwx.onrender.com/api/health))
- **Architecture Decision Records ([`docs/decisions/`](./docs/decisions/README.md)):**
  - [ADR-001](./docs/decisions/ADR-001-protected-event-listing.md) Protected Event Listing | [ADR-002](./docs/decisions/ADR-002-soft-delete-events-and-cancel-bookings.md) Soft-Delete Events | [ADR-003](./docs/decisions/ADR-003-immutable-seats-on-event-update.md) Immutable Seats on Update | [ADR-004](./docs/decisions/ADR-004-past-events-booking-and-admin-edits.md) Past Events & Admin Edits | [ADR-005](./docs/decisions/ADR-005-event-search-semantics.md) Search Semantics | [ADR-006](./docs/decisions/ADR-006-http-status-codes-and-error-contract.md) HTTP Status & Error Contract | [ADR-007](./docs/decisions/ADR-007-atomic-conditional-update-for-booking-concurrency.md) Atomic SQL Booking CTE
- **Requirements Traceability Matrix:** [`docs/traceability.md`](./docs/traceability.md)
- **Adversarial Test Matrix (`TC01`–`TC100`):** [`docs/adversarial-test-matrix.md`](./docs/adversarial-test-matrix.md)
- **Full Test & Coverage Report:** [`docs/test-report.md`](./docs/test-report.md)
- **Interactive API Docs (when running locally):** `http://localhost:4000/api/docs` (OpenAPI 3.0 JSON at `/api/docs.json`)

---

## 1. Architecture & Engineering Design

The backend follows strict SOLID boundaries with zero Express or Prisma leakage into business rules:

```text
React + Vite SPA (frontend/)
        │  REST/JSON + Bearer JWT
        ▼
Express Routes & Middleware (auth, role, rate-limit, Zod validation)
        │
        ▼
Thin Controllers (HTTP request/response translation only)
        │
        ▼
Domain Services (AuthService, EventService, BookingService)
        │  Depends only on Repository interfaces (DIP)
        ▼
Repositories
  ├── Prisma Repositories ──▶ PostgreSQL (Neon / PostgreSQL 16)
  └── In-Memory Fakes     ──▶ Fast deterministic unit & HTTP tests
        │
        ▼
Single Global Error Handler ({ error: { code, message, details? } })
```

### Key Technical Guarantees

- **Zero Overselling Under Parallel Load ([ADR-007](./docs/decisions/ADR-007-atomic-conditional-update-for-booking-concurrency.md)):** `POST /api/events/:id/book` executes a single-statement atomic PostgreSQL data-modifying CTE (`WITH updated AS (UPDATE events SET seats_available = seats_available - $n WHERE id = $id AND deleted_at IS NULL AND starts_at > $now AND seats_available >= $n RETURNING id, ticket_price_paise) INSERT INTO bookings ...`) wrapped in bounded deadlock retry (`withDeadlockRetry`) and optional `Idempotency-Key` deduplication. Concurrent 200-request bursts (`TC52`) cannot push `seatsAvailable` negative, exceed capacity, or exhaust connection pools.
- **Database Integrity Guardrails:** PostgreSQL enforces `CHECK` constraints (`seats_available >= 0`, `ticket_price_paise >= 0`, `tickets >= 1`, non-negative prices), unique indexes on `events.code`, `users.email`, and `(user_id, idempotency_key)`, and strict `RESTRICT` foreign keys (`TC77`, `TC97`).
- **Idempotent Atomic Cancellation:** `POST /api/bookings/:id/cancel` atomically transitions `WHERE id = $id AND status = 'CONFIRMED'` before returning tickets to `seatsAvailable`, guaranteeing parallel cancel requests restore seats only once (`409 Conflict` for subsequent attempts).
- **Safe Money & UTC Time:** Prices are stored in integer minor units (`ticketPricePaise`, `unitPricePaise`, `totalPricePaise`), never floating-point. Event timestamps are stored in UTC (`timestamptz(3)`), and "upcoming" vs "started" comparisons run strictly against the server's UTC clock.
- **Immutable Booking History ([ADR-002](./docs/decisions/ADR-002-soft-delete-events-and-cancel-bookings.md), [ADR-004](./docs/decisions/ADR-004-past-events-booking-and-admin-edits.md)):** Bookings capture a unit/total price snapshot so later admin price updates never alter past purchases. Deleting an event performs a soft delete (`deletedAt`) and atomically transitions its `CONFIRMED` bookings to `CANCELLED` so users still see historical records in **My Bookings**.

---

## 2. Tech Stack

| Layer | Technologies |
|---|---|
| Backend | Node.js 22, TypeScript, Express, Prisma ORM, PostgreSQL, Zod, bcryptjs, jsonwebtoken, Helmet, CORS, express-rate-limit, swagger-ui-express |
| Frontend | React 18, Vite, TypeScript, Tailwind CSS, React Router v6, Lucide React |
| Testing & Quality | Jest + Supertest (unit, HTTP API, PostgreSQL integration, parallel concurrency tests), Vitest + React Testing Library, ESLint, Prettier, GitHub Actions CI |

---

## 3. Quickstart & Local Setup

### Prerequisites

- **Node.js** `20+` (CI targets Node `22`) and **npm**
- A **PostgreSQL 16+** database URL (local PostgreSQL or Neon PostgreSQL)

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/Abhimishra68/event-ticket-booking.git
cd event-ticket-booking
npm run setup
```

`npm run setup` installs dependencies for the root runner, `backend/`, and `frontend/`, and runs `prisma generate`.

### 2. Configure Environment Variables

Copy the committed `.env.example` templates and configure your PostgreSQL connection string and JWT secret:

**macOS / Linux:**

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

**Windows (PowerShell):**

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Edit `backend/.env` and set:
- `DATABASE_URL` to your PostgreSQL connection string
- `JWT_SECRET` to a random string (at least 32 characters)

Keep `CORS_ORIGIN="http://localhost:5173"` and `VITE_API_BASE_URL=http://localhost:4000/api` for local development.

### 3. Apply Migrations & Seed Demo Data

```bash
npm run db:migrate
npm run db:seed
```

The idempotent seed script populates:
- **1 Admin account** and **1 Standard User account**
- **12 upcoming available events** across all four categories (`CONCERT`, `CONFERENCE`, `SPORTS`, `THEATRE`)
- **1 sold-out upcoming event** (`DEMO-SOLDOUT-01`, `0` seats left) so the disabled **Sold Out** Book button is immediately visible in the UI
- **1 past event** (`DEMO-PAST-01`) hidden from regular users and visible to Admins via **Include Past Events**

### 4. Start Backend & Frontend Together (Single Root Command)

```bash
npm run dev
```

| Service | Local URL |
|---|---|
| Frontend SPA (Vite + React) | `http://localhost:5173` |
| Backend REST API | `http://localhost:4000/api` |
| Health Check | `http://localhost:4000/api/health` |
| Swagger / OpenAPI Docs | `http://localhost:4000/api/docs` |

---

## 4. Seeded Demo Accounts

| Role | Email | Password | Capabilities |
|---|---|---|---|
| **ADMIN** | `admin@eventbooking.dev` | `AdminPass123!` | Browse/book events + `/admin` console (create, edit, add seats, soft-delete, toggle past events) |
| **USER** | `user@eventbooking.dev` | `UserPass123!` | Browse upcoming events, filter search, book tickets, view **My Bookings**, cancel upcoming bookings |

> You can override these default accounts via `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_USER_EMAIL`, and `SEED_USER_PASSWORD` in `backend/.env` (see [`backend/.env.example`](./backend/.env.example)).

---

## 5. API Endpoints Overview

Full request/response schemas and interactive **Try it out** controls are available at **`http://localhost:4000/api/docs`** (`/api/docs.json`).

| Method | Endpoint | Access | Summary |
|---|---|---|---|
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/register` | Public | Register `USER` account (ignores self-assigned roles, rate-limited) |
| `POST` | `/api/auth/login` | Public | Authenticate user and issue JWT (rate-limited) |
| `GET` | `/api/events` | Bearer JWT | List upcoming events sorted by `startsAt ASC` (`?includePast=true` for Admin) |
| `GET` | `/api/events/search` | Bearer JWT | Search upcoming events by `name`, `venue`, `category`, `from`/`to`, `minPrice`/`maxPrice` |
| `POST` | `/api/events` | Admin | Create event (`409` on duplicate normalized `code`) |
| `PUT` | `/api/events/:id` | Admin | Update metadata (`409` duplicate `code`, `400` if `seatsAvailable` is sent) |
| `DELETE` | `/api/events/:id` | Admin | Soft-delete event and mark confirmed bookings `CANCELLED` |
| `POST` | `/api/events/:id/add-seats` | Admin | Add whole integer `seats >= 1` atomically |
| `POST` | `/api/events/:id/book` | Bearer JWT | Atomically deduct `tickets >= 1` and store historical price snapshot |
| `GET` | `/api/bookings/me` | Bearer JWT | View own bookings newest-first with event details |
| `POST` | `/api/bookings/:id/cancel` | Booking Owner | Cancel before event starts (`403` non-owner, `409` past or double-cancel) |

---

## 6. Security Controls & Production Trade-Offs

### Implemented Baseline Controls

- **Password Hashing & JWT:** `bcryptjs` (12 default rounds), constant-time dummy compare on unknown emails, explicit `HS256` JWT signing/verification, fail-fast boot when `JWT_SECRET` is missing in `NODE_ENV=production`.
- **HTTP Hardening:** `helmet` security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, hidden `X-Powered-By`, CSP), env-driven strict CORS allow-list (blank/wildcard entries filtered), and `100kb` JSON body limit (`413 PAYLOAD_TOO_LARGE`).
- **Rate Limiting:** `express-rate-limit` on `/api/auth/*` (30 requests / 15-minute window returning `429 TOO_MANY_REQUESTS`).
- **Input Validation & Uniform Errors:** Zod validation on request bodies, UUID params, and query parameters; global error middleware returning consistent JSON (`{ error: { code, message, details? } }`) across `400`/`401`/`403`/`404`/`409`/`413`/`429`/`500` with zero stack traces or internal details leaked.
- **Secret Hygiene:** Zero `.env` secrets or database credentials tracked in Git history.

### Known Production Trade-Offs

For clarity during code review, a production deployment would additionally add:
1. **Distributed Rate-Limit Store:** Current auth rate limiting uses in-memory storage (resets on restart and is per-instance). Production multi-instance deployments should swap in a Redis store (and configure `TRUST_PROXY=true` behind a verified load balancer).
2. **JWT Revocation / Refresh Token Rotation:** Stateless `1h` access tokens cannot be revoked immediately upon logout or compromise without a Redis blocklist/denylist or short-lived access + refresh token rotation (`httpOnly` `SameSite` cookies to reduce XSS exposure over `localStorage`).
3. **Global Per-User / Per-IP Rate Limiting & Account Lockout:** Non-auth endpoints (`/api/events/search`, `/book`) are not currently rate-limited individually, and per-account exponential backoff after failed logins is not implemented.
4. **Structured Observability & Audit Trails:** Admin mutations and security events currently write minimal server console logs; production should emit structured JSON audit logs, request correlation IDs, and DB latency metrics without logging PII or tokens.

---

## 7. Screenshots & Responsive UX

| Screen | Desktop (`1280×800`) | Mobile (`375×812`) |
|---|---|---|
| **Upcoming Events Dashboard** | ![Upcoming Events Dashboard Desktop](./docs/screenshots/dashboard-desktop.png) | ![Upcoming Events Dashboard Mobile](./docs/screenshots/dashboard-mobile.png) |
| **Ticket Booking Modal** | ![Book Tickets Modal Desktop](./docs/screenshots/book-modal-desktop.png) | ![Book Tickets Modal Mobile](./docs/screenshots/book-modal-mobile.png) |
| **My Bookings & Cancellation** | ![My Bookings Desktop](./docs/screenshots/bookings-desktop.png) | ![My Bookings Mobile](./docs/screenshots/bookings-mobile.png) |
| **Admin Event Management** | ![Admin Dashboard Desktop](./docs/screenshots/admin-desktop.png) | ![Admin Dashboard Mobile](./docs/screenshots/admin-mobile.png) |

---

## 8. Running Automated Tests & Quality Checks

From the repository root:

```bash
npm run lint        # ESLint across backend + frontend
npm run typecheck   # TypeScript checks across backend + frontend
npm test            # Full backend Jest suite (PostgreSQL required) + frontend Vitest suite
npm run test:e2e    # Playwright real-Chrome end-to-end tests
npm run build       # Production TypeScript & Vite bundle builds
```

### Verified Test Summary (Current Session)

For detailed file-by-file breakdowns, code coverage tables, and the full 100-scenario mapping, see [`docs/test-report.md`](./docs/test-report.md) and [`docs/adversarial-test-matrix.md`](./docs/adversarial-test-matrix.md).

| Layer | Suite | Scope | Verified Result |
|---|---|---|---|
| **Backend** | `npm --prefix backend run test:coverage` | Unit tests (fakes), Supertest API, Security/CORS/Rate-Limit/404/405/413/500, Swagger `/api/docs`, Neon PostgreSQL integration, deleted-user `23503 -> 401`, literal wildcard search matching, cancel `INT4` overflow rollback, ACID trigger rollbacks, `CHECK`/`FK` integrity, & 200-request parallel concurrency bursts | **16 suites, 199 tests passed** (**93.02% stmts**, **98.82% services**) |
| **Frontend** | `npm --prefix frontend run test:coverage` | Vitest + React Testing Library covering Auth/RBAC/Logout/Mid-session `401` expiry (`TC96`), `apiClient` `60s` timeout & URL normalization, Upcoming Events & URL Search/Reset, modal keyboard focus traps (`useDialogFocus`), BookModal/Admin/Cancel double-submit locks, `Idempotency-Key`, stale `409` live sync (`TC94`), XSS JSX escaping (`TC82`), network failures (`TC87`), Admin CRUD, & Toast feedback | **8 test files, 45 tests passed** (**88.11% stmts**, **94.55% components**) |
| **E2E (Real Chrome)** | `npm run test:e2e` ([`e2e/README.md`](./e2e/README.md)) | Playwright full booking lifecycle (`TC100`), over-booking refusal (Journey 2), Admin CRUD & ADR-002 soft-delete history (Journey 3), XSS check (`TC82`), responsive checks (`TC90`), & adversarial QA (wildcards/weird inputs, double-clicks, expired JWT, two-tab last-seat race, network-drop retry, Back/Forward/Refresh URL sync, modal keyboard trap) | **3 spec files, 10 / 10 E2E tests passed** |

---

## 9. My AI Usage

- **Tools Used:** Antigravity IDE (Claude Opus, alongside Gemini for planning, Neon/cloud checks, and browser QA verification).
- **How AI Was Used:**
  - Used **Antigravity (Claude Opus)** as a pair programmer under strict human supervision: I made the architectural, product, QA, and deployment decisions, while the AI assisted with implementing code and tests following the Red → Green → Refactor rules in [`AGENTS.md`](./AGENTS.md).
  - Locked key edge cases upfront in [`ADR-001`](./docs/decisions/ADR-001-protected-event-listing.md)–[`ADR-007`](./docs/decisions/ADR-007-atomic-conditional-update-for-booking-concurrency.md) and tracked requirement-to-test mapping in [`docs/traceability.md`](./docs/traceability.md).
  - Executed test-first implementation loops across Auth, Event CRUD/Search, transactional booking/cancellation concurrency (`concurrency.db.api.test.ts`), the React + Tailwind SPA, OpenAPI `/api/docs`, adversarial QA (`docs/adversarial-test-matrix.md`), and live Render/Vercel/Neon deployment.
  - Note on planning history: initial setup explored automated workflow orchestration before adopting phase-by-phase human-directed TDD pair programming. All unedited, raw AI session logs are archived in [`prompts/`](./prompts/README.md) with only credentials, tokens, personal emails, and local machine paths redacted.
- **Reflection:** AI significantly accelerated boilerplate setup, test scaffolding, and edge-case brainstorming, allowing me to focus on Clean Architecture, atomic PostgreSQL concurrency guarantees, and adversarial QA. However, keeping strict human control over the TDD loop and independent verification was critical: locking contracts in ADRs prevented spec drift, and running real PostgreSQL integration tests plus live browser smoke checks caught subtle production bugs (such as parallel overselling risks, Neon scale-to-zero migration cold-start timeouts, and stale deleted-user JWT `23503 -> 401` handling) that generated code alone could miss. Reviewing every commit and test output ensured I understand and own every design trade-off in the codebase.
