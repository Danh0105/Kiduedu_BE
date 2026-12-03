-- Khuyến mãi gom về MỘT bảng promotions. Chạy lại được.
--   type   : ORDER | PRODUCT | PRODUCT_DETAIL | CATEGORY
--   ref_id : product_id / product_detail_id / category_id theo type (ORDER → NULL)
--   code   : mã voucher (NULL = không cần mã); quantity: số lượt tối đa (NULL = không giới hạn; thay usage_limit)
--   Bỏ is_voucher (code có giá trị = voucher) và bảng promotion_applicability:
--   dòng phạm vi đầu tiên của mỗi promotion → ghi vào chính promotion; các dòng sau → bản sao (code NULL).
--   Quyền promotion.read/create/update/delete cho ADMIN, STAFF.
BEGIN;
ALTER TABLE public.promotions ADD COLUMN IF NOT EXISTS type varchar(20) NOT NULL DEFAULT 'ORDER';
ALTER TABLE public.promotions ADD COLUMN IF NOT EXISTS ref_id int;
ALTER TABLE public.promotions ADD COLUMN IF NOT EXISTS quantity int;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'promotions' AND column_name = 'usage_limit') THEN
    EXECUTE 'UPDATE public.promotions SET quantity = usage_limit WHERE quantity IS NULL';
    EXECUTE 'ALTER TABLE public.promotions DROP COLUMN usage_limit';
  END IF;

  IF to_regclass('public.promotion_applicability') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO public.promotions
        (name, description, discount_type, discount_value, start_date, end_date, is_active,
         code, used_count, min_order_value, quantity, type, ref_id)
      SELECT p.name, p.description, p.discount_type, p.discount_value, p.start_date, p.end_date, p.is_active,
             NULL, 0, p.min_order_value, p.quantity,
             CASE WHEN a.product_id IS NOT NULL THEN 'PRODUCT' ELSE 'CATEGORY' END,
             COALESCE(a.product_id, a.category_id)
        FROM (SELECT pa.*, row_number() OVER (PARTITION BY pa.promotion_id ORDER BY pa.applicability_id) AS rn
                FROM public.promotion_applicability pa) a
        JOIN public.promotions p ON p.promotion_id = a.promotion_id
       WHERE a.rn > 1 AND COALESCE(a.product_id, a.category_id) IS NOT NULL
    $q$;
    EXECUTE $q$
      UPDATE public.promotions p
         SET type = CASE WHEN a.product_id IS NOT NULL THEN 'PRODUCT' ELSE 'CATEGORY' END,
             ref_id = COALESCE(a.product_id, a.category_id)
        FROM (SELECT pa.*, row_number() OVER (PARTITION BY pa.promotion_id ORDER BY pa.applicability_id) AS rn
                FROM public.promotion_applicability pa) a
       WHERE a.promotion_id = p.promotion_id AND a.rn = 1 AND COALESCE(a.product_id, a.category_id) IS NOT NULL
    $q$;
    EXECUTE 'DROP TABLE public.promotion_applicability';
  END IF;
END $$;

ALTER TABLE public.promotions DROP COLUMN IF EXISTS is_voucher;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_type_chk') THEN
    ALTER TABLE public.promotions ADD CONSTRAINT promotions_type_chk
      CHECK (type IN ('ORDER', 'PRODUCT', 'PRODUCT_DETAIL', 'CATEGORY'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_ref_chk') THEN
    ALTER TABLE public.promotions ADD CONSTRAINT promotions_ref_chk
      CHECK ((type = 'ORDER') = (ref_id IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_quantity_chk') THEN
    ALTER TABLE public.promotions ADD CONSTRAINT promotions_quantity_chk CHECK (quantity IS NULL OR quantity >= 0);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS promotions_type_ref_idx ON public.promotions (type, ref_id);

INSERT INTO public.permissions (code, description)
SELECT v.code, v.description
  FROM (VALUES ('promotion.read', 'Xem khuyến mãi'),
               ('promotion.create', 'Thêm khuyến mãi'),
               ('promotion.update', 'Sửa khuyến mãi'),
               ('promotion.delete', 'Xoá khuyến mãi')) AS v(code, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.code = v.code);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p ON p.code IN ('promotion.read', 'promotion.create', 'promotion.update', 'promotion.delete')
 WHERE upper(r.name) IN ('ADMIN', 'STAFF')
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);
COMMIT;
