BEGIN;
ALTER TABLE public.inventory_transfers DROP COLUMN IF EXISTS reference_no;
ALTER TABLE public.inventory_transfers DROP COLUMN IF EXISTS reference_type;
ALTER TABLE public.inventory_issues    DROP COLUMN IF EXISTS reference_type;
ALTER TABLE public.inventory_issues    DROP COLUMN IF EXISTS reason_code;
ALTER TABLE public.inventory_receipts  DROP COLUMN IF EXISTS reference_type;
ALTER TABLE public.inventory_receipts  DROP COLUMN IF EXISTS reason_code;
DROP TABLE IF EXISTS public.inventory_document_sequences;
COMMIT;
