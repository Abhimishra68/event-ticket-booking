# ADR-007: Atomic Conditional `UPDATE ... RETURNING` for Booking Concurrency

- **Status:** Accepted
- **Date:** 2026-12-11
- **Requirement Mapping:** `REQ-BKG-04`

## Context

When multiple users concurrently call `POST /api/events/:id/book` for the last remaining seats of an event, naive application logic (`read seats -> check seats >= n in JS -> write seats - n`) suffers from a classic check-then-act (TOCTOU) race condition. Under PostgreSQL's default `READ COMMITTED` isolation level, two simultaneous transactions can both read `seats_available = 5`, both pass the JavaScript check for `3` tickets, and both write `seats_available = 2` (or decrement below zero), overselling the event.

Additionally, under a burst of 20 simultaneous booking requests against remote Neon PostgreSQL, doing multiple sequential queries (`updateMany` + `findUniqueOrThrow`) inside an interactive transaction with Prisma's default 2000ms `maxWait` caused transaction wait contention on the 20-request burst test.

## Decision

`PrismaBookingRepository.bookTicketsAtomically` executes a **single-statement atomic PostgreSQL data-modifying CTE** wrapped in bounded deadlock retry (`withDeadlockRetry`):

```sql
WITH updated AS (
  UPDATE events
  SET seats_available = seats_available - $tickets,
      updated_at = $now
  WHERE id = $eventId::uuid
    AND deleted_at IS NULL
    AND starts_at > $now
    AND seats_available >= $tickets
  RETURNING id, ticket_price_paise
)
INSERT INTO bookings (
  id, user_id, event_id, tickets, unit_price_paise, total_price_paise, status, idempotency_key, booked_at
)
SELECT
  $bookingId::uuid, $userId::uuid, u.id, $tickets, u.ticket_price_paise,
  (u.ticket_price_paise::bigint * $tickets::bigint)::integer,
  'CONFIRMED'::"BookingStatus", $idempotencyKey::varchar(128), $now
FROM updated u
RETURNING ...
```

1. **Row-level mutual exclusion:** PostgreSQL acquires an exclusive row-level write lock on the target `events` row while evaluating and updating it. Concurrent transactions serialize cleanly on that row lock; each waiting transaction re-evaluates the `WHERE` predicate against the **latest committed** `seats_available` value once the previous statement finishes.
2. **All-or-nothing single SQL statement:** If `updated` returns a row, PostgreSQL inserts the `CONFIRMED` `Booking` row (computing `total_price_paise` from authoritative DB `ticket_price_paise`) inside the same statement's implicit ACID transaction. If `INSERT` fails (integer overflow `22003`, trigger/FK/unique idempotency error), PostgreSQL automatically rolls back `UPDATE events`.
3. **High-burst scalability (`TC52`):** Eliminating extra `BEGIN` / `INSERT` / `COMMIT` network hops while holding the `events` row lock keeps each request to **1 database roundtrip** on happy paths, preventing Prisma pool exhaustion (`P2024`/`P2028`) during 200-request parallel bursts against remote Neon PostgreSQL.
4. **Zero-row distinction:** Only when the CTE returns zero rows does the repository inspect `events` to return `404` (`NotFoundError`) vs `409` (`ConflictError` for already started or insufficient seats).

## Alternatives Considered

1. **Application-level read-check-write:** Rejected. Unsafe under concurrency without `SERIALIZABLE` retries; allows overselling and lost updates.
2. **`SELECT ... FOR UPDATE` followed by `UPDATE`:** Works safely for preventing overselling, but requires an extra roundtrip inside the locked transaction window (`SELECT ... FOR UPDATE` -> application logic -> `UPDATE` -> `INSERT`). Our single-statement conditional `UPDATE ... RETURNING` merges the lock acquisition, guard check, decrement, and `ticket_price_paise` read into one SQL statement, holding the row lock for fewer network roundtrips.
3. **Pessimistic table locks or `SERIALIZABLE` isolation:** Rejected due to unnecessary contention across unrelated events and retry complexity under expected conflict loads.

## Consequences

- `seats_available` can never go negative or be oversold under parallel requests, verified against Neon PostgreSQL (`tests/integration/concurrency.db.api.test.ts`: 20 parallel 1-ticket requests and 15 parallel 2-ticket requests for 5 seats).
- Loser requests receive deterministic `409 Conflict` responses without retries.
- Happy-path booking performs only two queries inside the transaction (`UPDATE ... RETURNING` + `INSERT INTO bookings`).
