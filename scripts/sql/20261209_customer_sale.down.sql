BEGIN;
DROP INDEX IF EXISTS public.orders_sale_id_order_date_idx;
ALTER TABLE public.orders DROP COLUMN IF EXISTS sale_id;
DROP TABLE IF EXISTS public.customer_sale;
DELETE FROM public.roles r
 WHERE lower(r.name) = 'sale'
   AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role_id = r.id);
COMMIT;
