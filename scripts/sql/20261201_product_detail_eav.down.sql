-- Rollback cho 20261201_product_detail_eav.sql. Chỉ dùng khi phải quay về code cũ.
-- Bảng/cột thêm mới (attribute_options, product_detail_attribute_values, cột mới của product_details…) được GIỮ
-- (code cũ bỏ qua chúng); chỉ trả lại tên bảng/cột mà code cũ cần.
BEGIN;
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
                WHERE table_schema = 'public' AND table_name = t AND column_name = 'product_detail_id')
       AND NOT (t = 'product_detail_attribute_values') THEN
      EXECUTE format('ALTER TABLE public.%I RENAME COLUMN product_detail_id TO variant_id', t);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'product_details' AND column_name = 'name') THEN
    ALTER TABLE public.product_details RENAME COLUMN name TO variant_name;
  END IF;
  IF to_regclass('public.uq_product_details_sku_not_null') IS NOT NULL THEN
    ALTER INDEX public.uq_product_details_sku_not_null RENAME TO uq_product_variants_sku_not_null;
  END IF;
  IF to_regclass('public.product_details_product_detail_id_seq') IS NOT NULL THEN
    ALTER SEQUENCE public.product_details_product_detail_id_seq RENAME TO product_variants_variant_id_seq;
  END IF;
  IF to_regclass('public.product_details') IS NOT NULL THEN ALTER TABLE public.product_details RENAME TO product_variants; END IF;
  IF to_regclass('public.product_detail_prices') IS NOT NULL THEN ALTER TABLE public.product_detail_prices RENAME TO product_variant_prices; END IF;
  IF to_regclass('public.product_detail_inventory') IS NOT NULL THEN ALTER TABLE public.product_detail_inventory RENAME TO product_variant_inventory; END IF;
  IF to_regclass('public.product_variant_rentals_deprecated') IS NOT NULL THEN ALTER TABLE public.product_variant_rentals_deprecated RENAME TO product_variant_rentals; END IF;
  IF to_regclass('public.product_variant_rental_prices_deprecated') IS NOT NULL THEN ALTER TABLE public.product_variant_rental_prices_deprecated RENAME TO product_variant_rental_prices; END IF;
  IF to_regclass('public.product_attribute_values_deprecated') IS NOT NULL THEN ALTER TABLE public.product_attribute_values_deprecated RENAME TO product_attribute_values; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'attributes' AND column_name = 'name') THEN
    ALTER TABLE public.attributes RENAME COLUMN name TO attribute_name;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'attributes' AND column_name = 'data_type') THEN
    ALTER TABLE public.attributes RENAME COLUMN data_type TO value_type;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'product_units' AND column_name = 'name') THEN
    ALTER TABLE public.product_units RENAME COLUMN name TO unit_name;
  END IF;
END $$;
COMMIT;
