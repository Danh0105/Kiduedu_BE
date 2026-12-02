-- Rollback cho 20261202_images_product_detail_cleanup.sql (chỉ khi quay về code phần 1).
-- Dựng lại product_images từ images (ref_table = 'products', status = 'USE'); alt_text/public_id cũ không khôi phục được.
-- sku sinh lại dạng SP{product_id}-{product_detail_id}; product_details.image_url để trống.
BEGIN;
CREATE TABLE IF NOT EXISTS public.product_images (
  image_id    serial PRIMARY KEY,
  image_url   varchar(255) NOT NULL,
  alt_text    varchar(255) NULL,
  is_primary  boolean NOT NULL DEFAULT false,
  product_id  int NULL REFERENCES public.products (product_id) ON DELETE CASCADE,
  public_id   varchar NULL,
  sort_order  int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON public.product_images (product_id);

INSERT INTO public.product_images (image_url, is_primary, product_id, sort_order)
SELECT i.url,
       i.url = p.image,
       i.ref_id,
       row_number() OVER (PARTITION BY i.ref_id ORDER BY i.id) - 1
  FROM public.images i
  JOIN public.products p ON p.product_id = i.ref_id
 WHERE i.ref_table = 'products' AND i.status = 'USE'
   AND NOT EXISTS (SELECT 1 FROM public.product_images x WHERE x.product_id = i.ref_id AND x.image_url = i.url);

ALTER TABLE public.product_details ADD COLUMN IF NOT EXISTS sku varchar(50);
UPDATE public.product_details SET sku = 'SP' || product_id || '-' || product_detail_id WHERE sku IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_details_sku_not_null ON public.product_details (sku) WHERE sku IS NOT NULL;
ALTER TABLE public.product_details ADD COLUMN IF NOT EXISTS image_url text;

-- Giữ bảng images và cột products.image (code cũ bỏ qua) để chạy lại script up không mất ảnh.
COMMIT;
