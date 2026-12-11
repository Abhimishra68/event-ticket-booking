# ADR-004: Past Events Booking Restriction and Admin Edits

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The business rules forbid booking an event whose `startsAt` timestamp has already passed (`startsAt <= now()` UTC). However, admins may still need to correct metadata on past events (such as fixing a typo in `name`/`venue`, updating details, or rescheduling `startsAt` to a future date).

## Decision

1. **Booking past events is forbidden:** `POST /api/events/:id/book` checks `startsAt > now()` on the server UTC clock (enforced both in service validation and in the atomic SQL `WHERE` condition) and rejects past events with `409 Conflict`.
2. **Admins can edit past events:** `PUT /api/events/:id` is allowed on non-deleted events regardless of whether `startsAt` is in the past or future.
3. **Price edits never affect past bookings:** Updating an event's ticket price updates only the event record; existing bookings retain their immutable `unitPrice` and `totalPrice` snapshots captured at booking time.
4. **Admin listing of past events:** `GET /api/events` returns only upcoming events by default (`startsAt > now()`), but accepts an **admin-only** query parameter `?includePast=true` so the Admin UI can list, inspect, and edit past events (non-admins passing `includePast=true` receive `403 Forbidden` or have it rejected cleanly — specifically `403 Forbidden`).

## Edge Cases & Nuances

- Cancelling a booking for an event whose `startsAt <= now()` is rejected with `409 Conflict` per the cancellation business rule ("only before the event starts").
- If an admin reschedules a past event's `startsAt` to a future timestamp via `PUT /api/events/:id`, it becomes an upcoming event again and can be booked.

## Consequences

- Strictly enforces the "no past event bookings" rule under both normal and concurrent execution.
- Keeps admin management practical without polluting the regular user's upcoming events feed.
