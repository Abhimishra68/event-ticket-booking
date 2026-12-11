# ADR-001: Protected Event Listing (`GET /api/events`)

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The assessment specification lists `GET /api/events` under **Protected** endpoints, while event discovery is the primary screen after a user logs in. We needed to decide whether `GET /api/events` should be publicly accessible or strictly require authentication, and how upcoming vs. past/deleted events are filtered.

## Decision

1. `GET /api/events` **requires a valid JWT** (`Authorization: Bearer <token>`). Unauthenticated or invalid-token requests are rejected with `401 Unauthorized`.
2. By default, `GET /api/events` returns only **upcoming, non-deleted** events (`startsAt > now()` on the server UTC clock and `deletedAt IS NULL`), ordered chronologically by `startsAt ASC`.
3. `GET /api/events/search` follows the same authentication and upcoming/non-deleted defaults.

## Edge Cases & Nuances

- Both `USER` and `ADMIN` roles can access `GET /api/events` and `GET /api/events/search`.
- On the frontend SPA, unauthenticated visitors are routed to Login/Register before viewing the upcoming events dashboard.
- Admin visibility into past events for editing is handled separately as defined in [ADR-004](./ADR-004-past-events-booking-and-admin-edits.md).

## Consequences

- Matches the specification's endpoint access table without ambiguity.
- Prevents unauthenticated scraping of internal event/capacity data while keeping the SPA flow straightforward after login.
