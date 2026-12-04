-- Chạy bằng role kidoedu_owner (deploy.sh). Highlight sản phẩm = tag dùng lại được (VD "Bán chạy").
--  tags: thư viện tag (tên không trùng, không phân biệt hoa thường).
--  product_tags: tag gắn cho sản phẩm (thứ tự hiển thị = sort_order).
--  Highlight cũ (products.origin): mỗi sản phẩm có chữ → 1 tag cùng tên. Cột origin giữ nguyên, không xoá.
BEGIN;

CREATE TABLE IF NOT EXISTS public.tags (
  id serial PRIMARY KEY,
  name varchar(100) NOT NULL,
  status smallint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);
CREATE UNIQUE INDEX IF NOT EXISTS tags_name_lower_key ON public.tags (lower(name));

CREATE TABLE IF NOT EXISTS public.product_tags (
  product_id int NOT NULL REFERENCES public.products(product_id) ON DELETE CASCADE,
  tag_id int NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, tag_id)
);
CREATE INDEX IF NOT EXISTS product_tags_tag_id_idx ON public.product_tags (tag_id);

INSERT INTO public.tags (name)
SELECT DISTINCT ON (lower(h)) h
  FROM (SELECT left(btrim(regexp_replace(origin, '\s+', ' ', 'g')), 100) AS h FROM public.products) s
 WHERE h <> ''
ON CONFLICT DO NOTHING;

INSERT INTO public.product_tags (product_id, tag_id)
SELECT p.product_id, t.id
  FROM public.products p
  JOIN public.tags t ON lower(t.name) = lower(left(btrim(regexp_replace(p.origin, '\s+', ' ', 'g')), 100))
ON CONFLICT DO NOTHING;

COMMIT;
