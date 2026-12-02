-- Feature admin-core-v2 / phần 1b (2026-12-02)
--   1) Bảng ảnh dùng chung toàn hệ thống: images (id, url, ref_table, ref_id, status USE/DELETE + cột audit).
--      Bỏ bảng product_images. Sản phẩm: ref_table = 'products', ref_id = product_id. Ảnh đại diện ở cột products.image.
--   2) product_details bỏ cột sku và image_url (ảnh SKU cũ chuyển vào images theo sản phẩm).
--   3) Thuộc tính EAV dùng chung toàn hệ thống: chỉ đổi code, không đổi schema.
-- Chạy SAU 20261201_product_detail_eav.sql, chạy lại được:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/20261202_images_product_detail_cleanup.sql
-- PHẢI backup DB trước (script XOÁ bảng product_images sau khi chép dữ liệu).
-- Deploy code mới ngay sau khi chạy (code cũ còn đọc product_images, product_details.sku/image_url).
-- Rollback: scripts/sql/20261202_images_product_detail_cleanup.down.sql
BEGIN;

-- ============================================================ 1) bảng images
CREATE TABLE IF NOT EXISTS public.images (
  id          serial PRIMARY KEY,
  url         text NOT NULL,
  ref_table   varchar(64) NOT NULL,
  ref_id      int NOT NULL,
  status      varchar(16) NOT NULL DEFAULT 'USE',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  int NULL,
  updated_by  int NULL
);
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS ref_table varchar(64) NOT NULL DEFAULT 'products';
ALTER TABLE public.images ALTER COLUMN ref_table DROP DEFAULT;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS status varchar(16) NOT NULL DEFAULT 'USE';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_images_status') THEN
    ALTER TABLE public.images ADD CONSTRAINT ck_images_status CHECK (status IN ('USE', 'DELETE'));
  END IF;
END $$;
DROP INDEX IF EXISTS public.idx_images_ref_id;
CREATE INDEX IF NOT EXISTS idx_images_ref ON public.images (ref_table, ref_id) WHERE status = 'USE';

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS image text;

-- ============================================================ 2) product_images → images + products.image
DO $$
BEGIN
  IF to_regclass('public.product_images') IS NOT NULL THEN
    -- Giữ thứ tự cũ (sort_order, image_id) vì images sắp theo id.
    INSERT INTO public.images (url, ref_table, ref_id, created_by, updated_by)
    SELECT pi.image_url, 'products', pi.product_id, p.created_by, p.created_by
      FROM public.product_images pi
      JOIN public.products p ON p.product_id = pi.product_id
     WHERE NULLIF(btrim(pi.image_url), '') IS NOT NULL
     ORDER BY pi.product_id, pi.sort_order, pi.image_id;

    UPDATE public.products p
       SET image = x.image_url
      FROM (SELECT DISTINCT ON (product_id) product_id, image_url
              FROM public.product_images
             WHERE NULLIF(btrim(image_url), '') IS NOT NULL
             ORDER BY product_id, is_primary DESC, sort_order, image_id) x
     WHERE x.product_id = p.product_id AND p.image IS NULL;

    DROP TABLE public.product_images;
  END IF;
END $$;

-- ============================================================ 3) product_details: bỏ image_url, sku
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'product_details' AND column_name = 'image_url') THEN
    INSERT INTO public.images (url, ref_table, ref_id, created_by, updated_by)
    SELECT DISTINCT ON (d.product_id, d.image_url) d.image_url, 'products', d.product_id, d.created_by, d.created_by
      FROM public.product_details d
     WHERE NULLIF(btrim(d.image_url), '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.images i
                        WHERE i.ref_table = 'products' AND i.ref_id = d.product_id AND i.url = d.image_url)
     ORDER BY d.product_id, d.image_url, d.product_detail_id;
    UPDATE public.products p
       SET image = (SELECT i.url FROM public.images i
                    WHERE i.ref_table = 'products' AND i.ref_id = p.product_id AND i.status = 'USE'
                    ORDER BY i.id LIMIT 1)
     WHERE p.image IS NULL;
    ALTER TABLE public.product_details DROP COLUMN image_url;
  END IF;
END $$;

DROP INDEX IF EXISTS public.uq_product_details_sku_not_null;
ALTER TABLE public.product_details DROP COLUMN IF EXISTS sku;

COMMIT;
