# ADR-002: Soft-Delete Events and Cancel Confirmed Bookings

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Admins can delete an event via `DELETE /api/events/:id`. An event may already have `CONFIRMED` or `CANCELLED` bookings attached to it. Hard-deleting the event row would either fail due to foreign-key constraints or cascade-delete users' booking history, destroying auditability and user visibility in "My Bookings".

## Decision

1. `DELETE /api/events/:id` performs a **soft delete** inside a single database transaction:
   - Sets `deletedAt = now()` (UTC) on the event.
   - Marks all `CONFIRMED` bookings for that event as `CANCELLED` (recording `cancelledAt = now()`).
2. Soft-deleted events are excluded from `GET /api/events`, `GET /api/events/search`, and any new booking attempts (`404 Not Found`).
3. Users can still view their historical bookings (including those marked `CANCELLED` because the event was deleted) in `GET /api/bookings/me`.
4. Event `code` remains **globally unique** across all events (including soft-deleted events) to prevent ambiguity in historical records and audit logs.
5. Calling `DELETE /api/events/:id` on an event that does not exist or is already soft-deleted returns `404 Not Found`.

## Edge Cases & Nuances

- Because the event is soft-deleted and all its `CONFIRMED` bookings are cancelled atomically, subsequent attempts by a user to call `POST /api/bookings/:id/cancel` on those bookings will see `status === 'CANCELLED'` and return `409 Conflict` (cannot cancel twice / already cancelled).
- Returning seats to `seatsAvailable` is unnecessary during event deletion because the event itself is permanently inactive (`deletedAt IS NOT NULL`), though `seatsAvailable` remains non-negative and consistent.

## Consequences

- Preserves referential integrity and complete user booking history.
- Prevents historical event code reuse from confusing past booking summaries.
