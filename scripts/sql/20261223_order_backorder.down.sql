BEGIN;
ALTER TABLE public.orders DROP COLUMN IF EXISTS backorder_days, DROP COLUMN IF EXISTS expected_delivery_at;
COMMIT;
