# Architecture Decision Records (ADRs)

This directory documents the key architectural and behavioral decisions made for the **Event Ticket Booking System** before implementation.

## Chosen Technology Stack

| Layer | Technology |
|---|---|
| Backend Runtime & Language | Node.js + TypeScript |
| Web Framework | Express |
| ORM & Database | Prisma ORM + PostgreSQL (Neon) |
| Validation & Security | Zod, bcrypt, JSON Web Tokens (JWT), Helmet, CORS, express-rate-limit |
| Frontend | React + Vite + TypeScript + Tailwind CSS |
| Backend Testing | Jest + Supertest (unit tests with in-memory fakes + API/concurrency integration tests against PostgreSQL) |
| Frontend Testing | Vitest + React Testing Library (RTL) |
| End-to-End Testing | Playwright |

## Decision Index

| ADR | Title | Status |
|---|---|---|
| [ADR-001](./ADR-001-protected-event-listing.md) | Protected Event Listing (`GET /api/events`) | Accepted |
| [ADR-002](./ADR-002-soft-delete-events-and-cancel-bookings.md) | Soft-Delete Events and Cancel Confirmed Bookings | Accepted |
| [ADR-003](./ADR-003-immutable-seats-on-event-update.md) | Immutable Seat Count on `PUT /api/events/:id` | Accepted |
| [ADR-004](./ADR-004-past-events-booking-and-admin-edits.md) | Past Events Booking Restriction and Admin Edits | Accepted |
| [ADR-005](./ADR-005-event-search-semantics.md) | Event Search Filtering Semantics (`GET /api/events/search`) | Accepted |
| [ADR-006](./ADR-006-http-status-codes-and-error-contract.md) | HTTP Status Codes and Consistent Error Contract | Accepted |
| [ADR-007](./ADR-007-atomic-conditional-update-for-booking-concurrency.md) | Atomic Conditional `UPDATE ... RETURNING` for Booking Concurrency | Accepted |
