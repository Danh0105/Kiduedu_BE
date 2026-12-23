-- Chạy bằng role kidoedu_owner (deploy.sh). Thương hiệu sản phẩm, dùng cho bộ lọc cửa hàng. Chạy lại được.
--  brands: thư viện thương hiệu (tên không trùng, không phân biệt hoa thường); status 0 = ẩn khỏi bộ lọc.
--  products.brand_id: mỗi sản phẩm tối đa 1 thương hiệu; null = chưa khai báo.
BEGIN;

CREATE TABLE IF NOT EXISTS public.brands (
  id serial PRIMARY KEY,
  name varchar(100) NOT NULL,
  status smallint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);
CREATE UNIQUE INDEX IF NOT EXISTS brands_name_lower_key ON public.brands (lower(name));

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS brand_id int REFERENCES public.brands(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS products_brand_id_idx ON public.products (brand_id);

COMMIT;
