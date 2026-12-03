-- Hoàn tác 20261203_promotions_single_table.sql (dựng lại promotion_applicability, is_voucher, usage_limit).
BEGIN;
CREATE TABLE IF NOT EXISTS public.promotion_applicability (
  applicability_id serial PRIMARY KEY,
  promotion_id int REFERENCES public.promotions (promotion_id) ON DELETE CASCADE,
  product_id int REFERENCES public.products (product_id) ON DELETE CASCADE,
  category_id int REFERENCES public.categories (category_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);
INSERT INTO public.promotion_applicability (promotion_id, product_id, category_id)
SELECT p.promotion_id,
       CASE p.type WHEN 'PRODUCT' THEN p.ref_id
                   WHEN 'PRODUCT_DETAIL' THEN (SELECT d.product_id FROM public.product_details d WHERE d.product_detail_id = p.ref_id)
       END,
       CASE WHEN p.type = 'CATEGORY' THEN p.ref_id END
  FROM public.promotions p WHERE p.type <> 'ORDER';
ALTER TABLE public.promotions ADD COLUMN IF NOT EXISTS is_voucher boolean NOT NULL DEFAULT false;
UPDATE public.promotions SET is_voucher = (code IS NOT NULL);
ALTER TABLE public.promotions ADD COLUMN IF NOT EXISTS usage_limit int;
UPDATE public.promotions SET usage_limit = quantity;
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS promotions_type_chk;
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS promotions_ref_chk;
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS promotions_quantity_chk;
DROP INDEX IF EXISTS public.promotions_type_ref_idx;
ALTER TABLE public.promotions DROP COLUMN IF EXISTS quantity;
ALTER TABLE public.promotions DROP COLUMN IF EXISTS ref_id;
ALTER TABLE public.promotions DROP COLUMN IF EXISTS type;
DELETE FROM public.role_permissions WHERE permission_id IN
  (SELECT id FROM public.permissions WHERE code IN ('promotion.read', 'promotion.create', 'promotion.update', 'promotion.delete'));
DELETE FROM public.permissions WHERE code IN ('promotion.read', 'promotion.create', 'promotion.update', 'promotion.delete');
COMMIT;
