-- Feature admin-core-v2 / phần 1: product → product_details + EAV thuộc tính + đơn vị tính (2026-12-01)
-- Áp dụng thủ công, chạy lại được (idempotent):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/20261201_product_detail_eav.sql
-- PHẢI backup DB trước (scripts/backup_postgres.sh). Không xoá bảng nào: bảng bỏ đi được đổi tên *_deprecated.
-- Rollback: scripts/sql/20261201_product_detail_eav.down.sql
-- Deploy code mới NGAY SAU khi chạy script này (code cũ không chạy được với tên bảng/cột mới).
BEGIN;

-- ============================================================ 1) đổi tên bảng
DO $$
BEGIN
  IF to_regclass('public.product_variants') IS NOT NULL AND to_regclass('public.product_details') IS NULL THEN
    ALTER TABLE public.product_variants RENAME TO product_details;
  END IF;
  IF to_regclass('public.product_variant_prices') IS NOT NULL AND to_regclass('public.product_detail_prices') IS NULL THEN
    ALTER TABLE public.product_variant_prices RENAME TO product_detail_prices;
  END IF;
  IF to_regclass('public.product_variant_inventory') IS NOT NULL AND to_regclass('public.product_detail_inventory') IS NULL THEN
    ALTER TABLE public.product_variant_inventory RENAME TO product_detail_inventory;
  END IF;
  -- Bảng không còn dùng: giữ dữ liệu, chỉ đổi tên.
  IF to_regclass('public.product_variant_rentals') IS NOT NULL THEN
    ALTER TABLE public.product_variant_rentals RENAME TO product_variant_rentals_deprecated;
  END IF;
  IF to_regclass('public.product_variant_rental_prices') IS NOT NULL THEN
    ALTER TABLE public.product_variant_rental_prices RENAME TO product_variant_rental_prices_deprecated;
  END IF;
  IF to_regclass('public.product_attribute_values') IS NOT NULL THEN
    ALTER TABLE public.product_attribute_values RENAME TO product_attribute_values_deprecated;
  END IF;
END $$;

-- Sequence của khoá chính đi theo tên mới cho dễ đọc (không bắt buộc).
DO $$
BEGIN
  IF to_regclass('public.product_variants_variant_id_seq') IS NOT NULL THEN
    ALTER SEQUENCE public.product_variants_variant_id_seq RENAME TO product_details_product_detail_id_seq;
  END IF;
END $$;

-- ============================================================ 2) variant_id → product_detail_id ở mọi bảng
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'product_details', 'product_detail_prices', 'product_detail_inventory',
    'inventory_batches', 'inventory_receipt_items', 'inventory_issue_items', 'inventory_transfer_items',
    'inventory_transactions', 'inventory_transaction_histories', 'inventory_daily_snapshot',
    'order_items', 'inventory_platform_order_allocations',
    'product_variant_rentals_deprecated', 'product_variant_rental_prices_deprecated'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = t AND column_name = 'variant_id')
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = t AND column_name = 'product_detail_id') THEN
      EXECUTE format('ALTER TABLE public.%I RENAME COLUMN variant_id TO product_detail_id', t);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'product_details' AND column_name = 'variant_name') THEN
    ALTER TABLE public.product_details RENAME COLUMN variant_name TO name;
  END IF;
  IF to_regclass('public.uq_product_variants_sku_not_null') IS NOT NULL THEN
    ALTER INDEX public.uq_product_variants_sku_not_null RENAME TO uq_product_details_sku_not_null;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_details_sku_not_null ON public.product_details (sku) WHERE sku IS NOT NULL;

-- ============================================================ 3) đơn vị tính (product_units)
CREATE TABLE IF NOT EXISTS public.product_units (
  unit_id serial PRIMARY KEY,
  name varchar(100) NOT NULL,
  description text
);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'product_units' AND column_name = 'unit_name') THEN
    ALTER TABLE public.product_units RENAME COLUMN unit_name TO name;
  END IF;
END $$;
ALTER TABLE public.product_units
  ADD COLUMN IF NOT EXISTS code varchar(32),
  ADD COLUMN IF NOT EXISTS dimension varchar(16) NOT NULL DEFAULT 'COUNT',
  ADD COLUMN IF NOT EXISTS allows_fraction boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS status smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
UPDATE public.product_units SET code = 'u' || unit_id WHERE code IS NULL;
ALTER TABLE public.product_units ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_units_code ON public.product_units (code);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_product_units_dimension') THEN
    ALTER TABLE public.product_units ADD CONSTRAINT ck_product_units_dimension
      CHECK (dimension IN ('COUNT','MASS','VOLUME','LENGTH','AREA','PACKAGING','OTHER'));
  END IF;
END $$;
-- Đơn vị mặc định 'pcs' (= baseUnit các item đã tạo trên Inventory Platform).
INSERT INTO public.product_units (code, name, dimension, allows_fraction)
VALUES ('pcs', 'Cái', 'COUNT', false)
ON CONFLICT (code) DO NOTHING;

-- ============================================================ 4) cột mới của product_details
ALTER TABLE public.product_details
  ADD COLUMN IF NOT EXISTS unit_id int REFERENCES public.product_units (unit_id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS tracking_type varchar(16) NOT NULL DEFAULT 'BATCH',
  ADD COLUMN IF NOT EXISTS allocation_strategy varchar(8) NOT NULL DEFAULT 'FIFO',
  ADD COLUMN IF NOT EXISTS require_expiry boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS low_stock_threshold int,
  ADD COLUMN IF NOT EXISTS created_by int,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
UPDATE public.product_details SET unit_id = (SELECT unit_id FROM public.product_units WHERE code = 'pcs') WHERE unit_id IS NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_product_details_tracking_type') THEN
    ALTER TABLE public.product_details ADD CONSTRAINT ck_product_details_tracking_type
      CHECK (tracking_type IN ('QUANTITY','BATCH','SERIAL','BATCH_SERIAL'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_product_details_allocation_strategy') THEN
    ALTER TABLE public.product_details ADD CONSTRAINT ck_product_details_allocation_strategy
      CHECK (allocation_strategy IN ('FIFO','FEFO','MANUAL'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_product_details_low_stock') THEN
    ALTER TABLE public.product_details ADD CONSTRAINT ck_product_details_low_stock
      CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ix_product_details_product_alive ON public.product_details (product_id) WHERE deleted_at IS NULL;

-- ============================================================ 5) EAV: attributes
CREATE TABLE IF NOT EXISTS public.attributes (
  attribute_id serial PRIMARY KEY,
  name varchar(100) NOT NULL
);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'attributes' AND column_name = 'attribute_name') THEN
    ALTER TABLE public.attributes RENAME COLUMN attribute_name TO name;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'attributes' AND column_name = 'value_type') THEN
    ALTER TABLE public.attributes RENAME COLUMN value_type TO data_type;
  END IF;
END $$;
ALTER TABLE public.attributes
  ADD COLUMN IF NOT EXISTS code varchar(64),
  ADD COLUMN IF NOT EXISTS data_type varchar(16) NOT NULL DEFAULT 'TEXT',
  ADD COLUMN IF NOT EXISTS unit varchar(20),
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS status smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
UPDATE public.attributes SET data_type = CASE upper(coalesce(data_type, ''))
    WHEN 'NUMBER' THEN 'NUMBER' WHEN 'INT' THEN 'NUMBER' WHEN 'INTEGER' THEN 'NUMBER' WHEN 'DECIMAL' THEN 'NUMBER'
    WHEN 'BOOLEAN' THEN 'BOOLEAN' WHEN 'BOOL' THEN 'BOOLEAN' WHEN 'DATE' THEN 'DATE'
    WHEN 'SELECT' THEN 'SELECT' WHEN 'MULTI_SELECT' THEN 'MULTI_SELECT' ELSE 'TEXT' END;
ALTER TABLE public.attributes ALTER COLUMN data_type TYPE varchar(16);
UPDATE public.attributes SET code = 'attr_' || attribute_id WHERE code IS NULL;
ALTER TABLE public.attributes ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_attributes_code ON public.attributes (code);
CREATE UNIQUE INDEX IF NOT EXISTS uq_attributes_name ON public.attributes (name);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_attributes_data_type') THEN
    ALTER TABLE public.attributes ADD CONSTRAINT ck_attributes_data_type
      CHECK (data_type IN ('TEXT','NUMBER','BOOLEAN','DATE','SELECT','MULTI_SELECT'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.attribute_options (
  option_id serial PRIMARY KEY,
  attribute_id int NOT NULL REFERENCES public.attributes (attribute_id) ON DELETE CASCADE,
  value varchar(100) NOT NULL,
  label varchar(100) NOT NULL,
  color_hex varchar(9),
  sort_order int NOT NULL DEFAULT 0,
  status smallint NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_attribute_options_value ON public.attribute_options (attribute_id, value);

-- ============================================================ 6) EAV: category_attributes
CREATE TABLE IF NOT EXISTS public.category_attributes (
  category_id int NOT NULL REFERENCES public.categories (category_id) ON DELETE CASCADE,
  attribute_id int NOT NULL REFERENCES public.attributes (attribute_id) ON DELETE CASCADE,
  PRIMARY KEY (category_id, attribute_id)
);
ALTER TABLE public.category_attributes
  ADD COLUMN IF NOT EXISTS is_variant_axis boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_filterable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS group_name varchar(100);

-- ============================================================ 7) EAV: giá trị theo product detail
CREATE TABLE IF NOT EXISTS public.product_detail_attribute_values (
  id bigserial PRIMARY KEY,
  product_detail_id int NOT NULL REFERENCES public.product_details (product_detail_id) ON DELETE CASCADE,
  attribute_id int NOT NULL REFERENCES public.attributes (attribute_id) ON DELETE RESTRICT,
  option_id int REFERENCES public.attribute_options (option_id) ON DELETE RESTRICT,
  value_text text,
  value_number numeric(18,4),
  value_boolean boolean,
  value_date date,
  CONSTRAINT ck_pdav_one_value CHECK (
    (option_id IS NOT NULL)::int + (value_text IS NOT NULL)::int + (value_number IS NOT NULL)::int
    + (value_boolean IS NOT NULL)::int + (value_date IS NOT NULL)::int = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pdav_detail_attr_option
  ON public.product_detail_attribute_values (product_detail_id, attribute_id, COALESCE(option_id, 0));
CREATE INDEX IF NOT EXISTS ix_pdav_detail ON public.product_detail_attribute_values (product_detail_id);
CREATE INDEX IF NOT EXISTS ix_pdav_attr_option ON public.product_detail_attribute_values (attribute_id, option_id);
CREATE INDEX IF NOT EXISTS ix_pdav_attr_number ON public.product_detail_attribute_values (attribute_id, value_number);

-- ============================================================ 8) chuyển specs (JSON tự do) → EAV (TEXT)
-- specs dạng mảng [{key,label,value,unit,group,order}] hoặc object {key: value}. Chỉ chạy cho detail chưa có giá trị EAV.
CREATE TEMP TABLE _spec_rows ON COMMIT DROP AS
WITH raw AS (
  SELECT d.product_detail_id, p.category_id, s.elem
    FROM public.product_details d
    JOIN public.products p ON p.product_id = d.product_id
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.specs) = 'array' THEN d.specs ELSE '[]'::jsonb END) AS s(elem)
  UNION ALL
  SELECT d.product_detail_id, p.category_id, jsonb_build_object('key', o.key, 'label', o.key, 'value', o.value #>> '{}')
    FROM public.product_details d
    JOIN public.products p ON p.product_id = d.product_id
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(d.specs) = 'object' THEN d.specs ELSE '{}'::jsonb END) AS o(key, value)
)
SELECT product_detail_id, category_id,
       left(coalesce(nullif(trim(elem->>'label'), ''), trim(elem->>'key')), 100) AS label,
       left('spec_' || trim(both '_' from regexp_replace(lower(coalesce(nullif(trim(elem->>'key'), ''), elem->>'label')), '[^a-z0-9]+', '_', 'g')), 64) AS code,
       nullif(trim(elem->>'value'), '') AS value,
       left(nullif(trim(elem->>'unit'), ''), 20) AS unit,
       left(nullif(trim(elem->>'group'), ''), 100) AS group_name,
       coalesce((elem->>'order')::int, 0) AS sort_order
  FROM raw
 WHERE jsonb_typeof(elem) = 'object'
   AND coalesce(nullif(trim(elem->>'key'), ''), nullif(trim(elem->>'label'), '')) IS NOT NULL
   AND nullif(trim(elem->>'value'), '') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.product_detail_attribute_values v WHERE v.product_detail_id = raw.product_detail_id);

DELETE FROM _spec_rows WHERE code IN ('spec_', 'spec');

-- Lượt 1: tên = nhãn. Lượt 2: mã nào chưa vào được (trùng tên) thì thêm hậu tố mã vào tên.
INSERT INTO public.attributes (code, name, data_type, unit)
SELECT DISTINCT ON (code) code, label, 'TEXT', unit
  FROM _spec_rows
 ORDER BY code, label
ON CONFLICT DO NOTHING;
INSERT INTO public.attributes (code, name, data_type, unit)
SELECT DISTINCT ON (r.code) r.code, left(r.label || ' (' || r.code || ')', 100), 'TEXT', r.unit
  FROM _spec_rows r
 WHERE NOT EXISTS (SELECT 1 FROM public.attributes a WHERE a.code = r.code)
 ORDER BY r.code, r.label
ON CONFLICT DO NOTHING;

INSERT INTO public.product_detail_attribute_values (product_detail_id, attribute_id, value_text)
SELECT DISTINCT ON (r.product_detail_id, a.attribute_id) r.product_detail_id, a.attribute_id, r.value
  FROM _spec_rows r JOIN public.attributes a ON a.code = r.code
 ORDER BY r.product_detail_id, a.attribute_id
ON CONFLICT DO NOTHING;

INSERT INTO public.category_attributes (category_id, attribute_id, sort_order, group_name)
SELECT DISTINCT ON (r.category_id, a.attribute_id) r.category_id, a.attribute_id, r.sort_order, r.group_name
  FROM _spec_rows r JOIN public.attributes a ON a.code = r.code
 WHERE r.category_id IS NOT NULL
 ORDER BY r.category_id, a.attribute_id, r.sort_order
ON CONFLICT (category_id, attribute_id) DO NOTHING;

-- ============================================================ 9) quyền mới, cấp cho role admin
INSERT INTO public.permissions (code, description)
SELECT v.code, v.description FROM (VALUES
  ('product.create', 'Tạo sản phẩm'),
  ('product.read', 'Xem danh sách sản phẩm (admin)'),
  ('product.update', 'Sửa sản phẩm / product detail'),
  ('product.delete', 'Xoá / ẩn sản phẩm'),
  ('product.attribute.manage', 'Quản lý thuộc tính EAV và thuộc tính của danh mục'),
  ('unit.manage', 'Quản lý đơn vị tính')
) AS v(code, description)
WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.code = v.code);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p ON p.code IN ('product.create','product.read','product.update','product.delete','product.attribute.manage','unit.manage')
 WHERE lower(r.name) IN ('admin', 'superadmin', 'super_admin')
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

COMMIT;
