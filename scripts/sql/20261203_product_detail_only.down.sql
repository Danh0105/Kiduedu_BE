-- Hoàn tác 20261203_product_detail_only.sql: cart_items quay lại product_id (suy ra từ SKU).
BEGIN;
ALTER TABLE public.order_items ALTER COLUMN product_detail_id DROP NOT NULL;
DROP INDEX IF EXISTS public.cart_items_cart_detail_uq;
ALTER TABLE public.cart_items DROP CONSTRAINT IF EXISTS cart_items_product_detail_fk;
ALTER TABLE public.cart_items ADD COLUMN IF NOT EXISTS product_id int;
UPDATE public.cart_items ci SET product_id = d.product_id
  FROM public.product_details d WHERE d.product_detail_id = ci.product_detail_id;
ALTER TABLE public.cart_items ADD CONSTRAINT cart_items_product_id_fk
  FOREIGN KEY (product_id) REFERENCES public.products (product_id) ON DELETE CASCADE;
ALTER TABLE public.cart_items DROP COLUMN product_detail_id;
COMMIT;
