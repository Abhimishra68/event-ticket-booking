# ADR-003: Immutable Seat Count on `PUT /api/events/:id`

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Event capacity (`seatsAvailable`) is mutated concurrently by user bookings (`POST /api/events/:id/book`), user cancellations (`POST /api/bookings/:id/cancel`), and admin seat additions (`POST /api/events/:id/add-seats`). Allowing `PUT /api/events/:id` to overwrite `seatsAvailable` alongside metadata (name, venue, price, date) would introduce lost-update race conditions and seat count drift.

## Decision

1. `PUT /api/events/:id` **cannot modify `seatsAvailable`**.
2. If a request body to `PUT /api/events/:id` includes `seatsAvailable` (or `seats`), the validation layer **explicitly rejects the request with `400 Bad Request`** rather than silently stripping/ignoring the field.
3. `seatsAvailable` changes exclusively through:
   - `POST /api/events/:id/add-seats` (Admin only, integer `seats >= 1`)
   - `POST /api/events/:id/book` (atomic decrement)
   - `POST /api/bookings/:id/cancel` (atomic increment)

## Edge Cases & Nuances

- Rejecting `seatsAvailable` with `400` (e.g., via Zod `.strict()` or explicit disallowed-field refinement) ensures clients and tests receive immediate, clear feedback instead of believing a seat change succeeded when it was ignored.
- On the Admin Edit UI, seat count is displayed as read-only in the edit modal/form, while adding seats uses a dedicated "Add Seats" action calling `POST /api/events/:id/add-seats`.

## Consequences

- Eliminates lost updates between metadata edits and concurrent ticket bookings.
- Keeps seat inventory changes fully auditable through dedicated endpoints.
