-- Enforce core inventory, ticket count, and money invariants directly in PostgreSQL
ALTER TABLE "events"
    ADD CONSTRAINT "events_ticket_price_paise_check" CHECK ("ticket_price_paise" >= 0),
    ADD CONSTRAINT "events_seats_available_check" CHECK ("seats_available" >= 0);

ALTER TABLE "bookings"
    ADD CONSTRAINT "bookings_tickets_check" CHECK ("tickets" >= 1),
    ADD CONSTRAINT "bookings_unit_price_paise_check" CHECK ("unit_price_paise" >= 0),
    ADD CONSTRAINT "bookings_total_price_paise_check" CHECK ("total_price_paise" >= 0);
