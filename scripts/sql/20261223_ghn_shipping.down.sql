BEGIN;
DROP TABLE IF EXISTS public.shipments;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_fee_estimate;
ALTER TABLE public.products
  DROP COLUMN IF EXISTS weight_gram,
  DROP COLUMN IF EXISTS length_cm,
  DROP COLUMN IF EXISTS width_cm,
  DROP COLUMN IF EXISTS height_cm;
COMMIT;
