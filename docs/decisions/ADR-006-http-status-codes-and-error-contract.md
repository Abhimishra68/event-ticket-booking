# ADR-006: HTTP Status Codes and Consistent Error Contract

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Consistent HTTP status codes and a uniform JSON error payload are required across all endpoints so both automated tests and the React frontend can reliably handle validation failures, authorization denials, missing resources, and business conflicts without leaking stack traces.

## Decision

1. **Status Code Mapping:**
   - `400 Bad Request`: Schema/input validation errors (Zod), malformed IDs/JSON, invalid ticket/seat counts (`0`, negative, float, non-numeric), inverted search ranges (`from > to`, `minPrice > maxPrice`), or attempting to pass `seatsAvailable` in `PUT /api/events/:id`.
   - `401 Unauthorized`: Missing, malformed, or expired JWT, or invalid login credentials.
   - `403 Forbidden`: Authenticated `USER` attempting an `ADMIN`-only action (create/update/delete event, add seats, `?includePast=true`), or a user attempting to cancel another user's booking.
   - `404 Not Found`: Target event or booking does not exist, or event has been soft-deleted (`deletedAt IS NOT NULL`).
   - `409 Conflict`:
     - Duplicate user email on registration.
     - Duplicate event `code` on create or update (`PUT /api/events/:id`).
     - Insufficient `seatsAvailable` when booking (`tickets > seatsAvailable`).
     - Attempting to book a past event (`startsAt <= now()`).
     - Attempting to cancel a booking after the event has started (`startsAt <= now()`).
     - Attempting to cancel a booking that is already `CANCELLED` (double cancellation).

2. **Standard Error Response Envelope:**
   All error responses are produced by a single global Express error-handling middleware translating centralized domain error classes (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`):

   ```json
   {
     "error": {
       "code": "CONFLICT",
       "message": "Not enough seats available for this event",
       "details": []
     }
   }
   ```

   - `details` is optional (populated for field-level Zod validation errors).
   - Stack traces and raw database errors are **never** returned in HTTP responses.

## Edge Cases & Nuances

- If an unexpected/unhandled error occurs (e.g., transient DB connection failure), the error middleware logs the full error server-side and returns `500 Internal Server Error` with `{ "error": { "code": "INTERNAL_ERROR", "message": "An unexpected error occurred" } }`.
- In `POST /api/auth/register`, if a client sends a `role` field (e.g., `"role": "ADMIN"`), registration either rejects it with `400` or strictly ignores it and creates `USER` (per strict input validation, `.strict()` / explicit schema picking ensures self-assigned `ADMIN` privilege escalation is impossible).

## Consequences

- Controllers stay thin and free of ad-hoc `res.status(...)` error formatting.
- Frontend forms and toast/alert banners can parse `error.message` and `error.details` uniformly across every endpoint.
