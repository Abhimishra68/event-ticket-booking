# ADR-005: Event Search Filtering Semantics (`GET /api/events/search`)

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Users must be able to search and filter upcoming events by `name`, `venue`, `category`, date range (`from`/`to`), and price range (`minPrice`/`maxPrice`). Ambiguity in matching rules (case sensitivity, partial vs. exact, inclusive bounds, date-only boundaries, inverted ranges) can cause inconsistent backend queries and frontend filter behavior.

## Decision

1. **Base scope:** `GET /api/events/search` requires authentication (`401` if missing) and always restricts results to **upcoming, non-deleted** events (`startsAt > now()` UTC and `deletedAt IS NULL`), ordered by `startsAt ASC`.
2. **Text & category matching:**
   - `name`: case-insensitive partial match (`contains`, `mode: 'insensitive'`).
   - `venue`: case-insensitive partial match (`contains`, `mode: 'insensitive'`).
   - `category`: case-insensitive exact match (trimmed and uppercased/compared case-insensitively against allowed categories).
3. **Date range (`from`, `to`) — inclusive:**
   - `from`: `startsAt >= parsedFrom` (UTC). If passed as a date-only string (`YYYY-MM-DD`), normalized to `00:00:00.000Z`.
   - `to`: `startsAt <= parsedTo` (UTC). If passed as a date-only string (`YYYY-MM-DD`), normalized to `23:59:59.999Z` so events occurring any time on the `to` date are included.
4. **Price range (`minPrice`, `maxPrice`) — inclusive:**
   - `ticketPrice >= minPrice` and `ticketPrice <= maxPrice`, compared safely in integer minor units (e.g., paise/cents) or exact decimal representation — never floating-point arithmetic.
5. **Invalid or inverted ranges:**
   - Malformed dates/numbers, negative prices, `from > to`, or `minPrice > maxPrice` are rejected with `400 Bad Request`.
6. **Combinability:** All provided filters combine with logical `AND`. Calling `GET /api/events/search` with no query parameters returns all upcoming non-deleted events.

## Edge Cases & Nuances

- Whitespace-only `name` or `venue` query values are trimmed and treated as omitted rather than failing.
- Passing an empty string for `category` is treated as omitted; passing an unknown category returns `400 Bad Request` if validated against the category enum, or empty results if open-ended. We validate against the supported event category set (`CONCERT`, `CONFERENCE`, `SPORTS`, `THEATRE`, `WORKSHOP`, `OTHER` or the defined enum) consistently across create, update, and search.

## Consequences

- Provides predictable, user-friendly search behavior from both API clients and the React filter bar.
- Prevents subtle off-by-one-day bugs on date-picker searches by normalizing date-only `to` inputs to end-of-day UTC.
