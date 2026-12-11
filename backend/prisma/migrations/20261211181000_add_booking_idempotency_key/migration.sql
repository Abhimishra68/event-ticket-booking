-- Add optional per-user idempotency key for network-retry / double-click safe bookings
ALTER TABLE "bookings"
    ADD COLUMN "idempotency_key" VARCHAR(128);

-- PostgreSQL treats multiple NULLs as distinct, enforcing uniqueness only when idempotency_key is provided
CREATE UNIQUE INDEX "bookings_user_id_idempotency_key_key"
    ON "bookings"("user_id", "idempotency_key");
