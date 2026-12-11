# AGENTS.md — Project Memory & Autonomous Engineering Rules

This file is automatically loaded by Antigravity on every turn in this workspace. It defines the non-negotiable requirements, autonomous TDD execution rules, commit protocol, and deliverables for the Incubyte **Event Ticket Booking System** assessment.

---

## 1. Source of Truth & Traceability
- **Primary specification:** Incubyte *"TDD Kata: Event Ticket Booking System"*, Pre-Placement Talk FAQ, and Software Craftsperson Apprentice JD.
- Every requirement below is mandatory. Every backend and frontend feature must map to automated tests tracked in `docs/traceability.md`.

---

## 2. Non-Negotiable Functional Requirements (100% PDF Alignment)

### 2.1 Backend API (RESTful)
- **Stack:** Node.js + TypeScript + Express + Prisma ORM + PostgreSQL (real relational DB — **never** an in-memory DB).
- **Authentication:** User registration and login using bcrypt password hashing and token-based JWT authentication + role-based authorization (`USER`, `ADMIN`).

### 2.2 Exact API Endpoints
| Method | Endpoint | Access | Exact Behavior |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register user (`name`, `email`, `password`). Ignore/reject self-assigned `role` (always `USER`; `ADMIN` comes from seed). |
| `POST` | `/api/auth/login` | Public | Authenticate user and return JWT. |
| `POST` | `/api/events` | Protected (Admin) | Create a new event. Reject duplicate `code` (`409`). |
| `GET` | `/api/events` | Protected | View list of all **upcoming** events (`startsAt > now()`, excluding soft-deleted). |
| `GET` | `/api/events/search` | Protected | Search upcoming events by `name`, `venue`, `category`, date range (`from`/`to`), or price range (`minPrice`/`maxPrice`). |
| `PUT` | `/api/events/:id` | Protected (Admin) | Update event details. Reject duplicate `code` (`409`). Seats change only via `add-seats` and bookings. |
| `DELETE` | `/api/events/:id` | Protected (Admin) | Delete an event (per ADR: soft-delete event and mark confirmed bookings cancelled so history stays intact). |
| `POST` | `/api/events/:id/book` | Protected | Body `{ "tickets": n }`. Decreases `seatsAvailable` by `n` atomically and creates booking record. |
| `POST` | `/api/events/:id/add-seats` | Protected (Admin) | Body `{ "seats": n }` (`n` whole number ≥ 1). Increases `seatsAvailable` by `n`. |
| `GET` | `/api/bookings/me` | Protected | View the logged-in user's bookings (with event details). |
| `POST` | `/api/bookings/:id/cancel` | Protected (Owner) | Cancel booking (owner only, before event starts, cannot cancel twice, returns tickets to `seatsAvailable`). |

### 2.3 Required Event Fields
Every event must have:
1. Unique `id`
2. Unique `code` (normalized: trimmed, uppercase)
3. `name`
4. `venue`
5. `category` (e.g., `CONCERT`, `CONFERENCE`, `SPORTS`, `THEATRE`)
6. Date and time (`startsAt`, stored in UTC)
7. Ticket price (stored safely as integer minor units / `Decimal`, **never** floating-point)
8. Number of seats available (`seatsAvailable`, integer ≥ 0)

### 2.4 Mandatory Business Rules
1. **Unique event code:** No two events may share an event code. Adding **or updating** an event with a code that already exists must be rejected with a clear error (`409 Conflict`).
2. **Ticket count:** `tickets` must be a **whole number ≥ 1** and **≤ `seatsAvailable`**. Invalid requests (`0`, negative, decimal/float, string, `null`, missing, or `> seatsAvailable`) must be rejected with a clear error (`400` / `409`), and **`seatsAvailable` must remain completely unchanged**.
3. **No past events:** An event whose date and time have already passed (`startsAt <= now()` on server UTC clock) cannot be booked.
4. **Booking record:** Every successful booking must store: `userId`, `eventId`, `tickets`, `unitPrice` (snapshot at booking time), `totalPrice` (`unitPrice × tickets` at time of booking), `bookedAt` timestamp, and `status` (`CONFIRMED` or `CANCELLED`). Later event price edits must never alter historical bookings.
5. **Cancellation:** Only the user who made the booking can cancel it (`403` otherwise), and **only before the event starts**. Cancelling marks the booking `CANCELLED` and returns its tickets to `seatsAvailable`. **A booking cannot be cancelled twice** (`409` on second attempt, seats returned only once even under concurrent requests).

### 2.5 Frontend SPA Requirements
- **Stack:** HTML5, CSS3, Tailwind CSS, React (Vite + TypeScript SPA).
- **Mandatory Screens & Flows:**
  1. User registration and login forms with clear validation and error states.
  2. Dashboard / homepage displaying all upcoming events.
  3. Search and filter UI (name, venue, category, date range, price range).
  4. **"Book" button** on each event letting the user choose ticket quantity. **Must be disabled if the event is sold out (`seatsAvailable === 0`) or has already started.**
  5. **"My Bookings" page** listing the logged-in user's bookings, with a **"Cancel" button** shown only on bookings that can still be cancelled (`CONFIRMED` and event has not started).
  6. **Admin UI** (visible/accessible only to Admin users) to add, update, and delete events, and to add seats.
  7. Visually appealing, responsive (mobile, tablet, desktop), accessible UX.

---

## 3. Autonomous Execution, TDD & Git Commit Rules (CRITICAL)

### 3.1 Agent Runs All Tests & Commits Automatically
- **Do NOT ask the user to manually run tests or manually run `git commit`.**
- Antigravity MUST execute every test run, verify failures/passes in the terminal, and execute every individual `git commit` command directly during each step.

### 3.2 Fresh Repository Rule
- Must be a brand-new Git repository (`git init -b main`) created strictly after receiving this assessment.
- Root `.gitignore` must exclude `.env`, `node_modules/`, `dist/`, `coverage/`, `playwright-report/`, and OS temp files before the first commit.

### 3.3 Strict Red → Green → Refactor Commit Discipline (WHEN to Commit)
Never dump or batch an entire feature or Red+Green together into a single commit. Execute separate, sequential commits for every rule:
1. **RED Commit (`test(scope): ...`):**
   - Write the test first.
   - Run the test suite in terminal and verify the new test **fails** for the expected reason (compilation/assertion failure on missing behavior, not broken syntax).
   - Run `git commit` **immediately** before writing production code.
2. **GREEN Commit (`feat(scope): ...` or `fix(scope): ...`):**
   - Write the minimal production code required to make the failing test pass.
   - Run the test suite in terminal and verify **all tests pass**.
   - Run `git commit` **immediately**.
3. **REFACTOR Commit (`refactor(scope): ...`, when applicable):**
   - Improve structure, naming, or remove duplication while keeping SOLID boundaries clean.
   - Run tests in terminal to verify **all tests remain green**, then commit separately.
4. **Setup / Docs / Schema Commits (`chore(scope): ...`, `docs(scope): ...`):**
   - Commit tooling, Prisma migrations, ADRs, and documentation in small, logical commits that narrate the development journey.

### 3.4 Exact Commit Message & AI Co-Authorship Format (PDF Mandate)
Every commit where AI assisted (boilerplate, tests, code, debugging, docs) MUST use this exact layout — subject line, blank line, narrative body explaining what changed and how AI was used, **TWO empty lines**, and the `Co-authored-by` trailer:

```text
feat(booking): enforce atomic seat deduction on ticket booking

Used Antigravity to implement transactional conditional seat update in
PrismaBookingRepository and verified all booking unit and API tests pass.


Co-authored-by: Antigravity <AI@users.noreply.github.com>
```

- **Tip for Windows PowerShell / Git:** Pass multi-line commit messages via a temporary file (`git commit -F <temp-msg-file>` and delete the temp file, or multiple `-m` flags carefully checked with `git log -1 --format=%B`) so the **two empty lines** before `Co-authored-by:` are preserved verbatim.
- **Never** backdate timestamps, rebase/rewrite history to fake TDD, or alter commit dates.

---

## 4. Architecture, Concurrency & Security Standards ("The HOW")

1. **Clean Layered Architecture & SOLID:**
   - `Routes` → `Middleware (auth, role, Zod validation, rate-limit)` → `Controllers (HTTP translation only)` → `Services (pure business rules, zero Express/Prisma coupling)` → `Repository Interfaces` → `Prisma Repositories` (plus `InMemory Fake Repositories` for fast unit tests).
   - Centralized domain errors (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`) mapped in one global error middleware returning a consistent JSON error shape.
2. **Concurrency Safety (Proven by Parallel Tests):**
   - Booking MUST use an **atomic conditional update** (`UPDATE ... SET seats_available = seats_available - n WHERE id = ? AND seats_available >= n AND starts_at > NOW() AND deleted_at IS NULL`) inside a DB transaction together with inserting the `Booking` row. Prove with a test firing 20 concurrent booking requests that seats never go below 0 and confirmed tickets never exceed capacity.
   - Cancellation MUST atomically transition `WHERE id = ? AND status = 'CONFIRMED'` inside a transaction with returning seats so concurrent cancel requests never refund seats twice.
3. **Security Baseline:**
   - `bcrypt` password hashing, short-lived JWT, `helmet`, strict CORS allow-list from env, rate limiting on `/api/auth/*`, Zod validation on body/params/query, strict resource ownership checks, no stack traces leaked in responses, `.env.example` committed and zero secrets in Git.

---

## 5. Mandatory Deliverables & `prompts/` Rules (Option A)

1. **`prompts/` Folder (Raw Unedited Chat History — Immediate Rejection if Edited/Summarized):**
   - Must live at `<repo-root>/prompts/`.
   - Must include **EVERY** AI session used on this assessment — **including both initial planning conversations (`73603f27-530c-46f0-b170-eb7f1b5c7f11` and `7877718c-f0cb-47a3-8022-b0ef67bc2350`)** in `prompts/` alongside every phase session (`P0` through `P9`).
   - Export raw transcripts (`transcript.jsonl` / `transcript_full.jsonl` from `C:\Users\abhis\.gemini\antigravity\brain\<conversation-id>\.system_generated\logs\`) verbatim without summarizing, editing, or converting.
   - **Permitted redactions ONLY:** redact database URLs/passwords/JWT secrets/API keys, personal email/phone, and local machine user paths (replace `C:\Users\abhis` with `<USER_HOME>`). Never alter or remove prompt/response wording.
2. **`README.md` (All 5 Mandatory Sections):**
   - Clear project & architecture explanation (with diagram and links to `docs/decisions/`).
   - Detailed local setup and run instructions for both backend and frontend + seeded test accounts.
   - Screenshots of the final application in action (desktop & mobile).
   - Mandatory **"My AI Usage"** section:
     - Tools used (Antigravity IDE + Claude Opus / Gemini).
     - How AI was used across architecture ADRs, TDD Red-Green-Refactor loops, concurrency tests, React UI, and QA.
     - Transparent Option A context (noting initial exploration of full automation during planning before adopting phase-by-phase human-directed TDD pair programming), leaving the personal reflection paragraph for the candidate's own words.
   - Test report summary (linking to full `docs/test-report.md` with unit, integration, frontend, and E2E results + coverage).
3. **Phase Definition of Done:**
   - Every prompt/phase ends ONLY after lint, typecheck, and all tests pass in terminal, commits are verified via `git log`, and `docs/traceability.md` is updated.
