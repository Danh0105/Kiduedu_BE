BEGIN;
DROP INDEX IF EXISTS public.users_phone_number_key;
ALTER TABLE public.users DROP COLUMN IF EXISTS phone_number;
COMMIT;
