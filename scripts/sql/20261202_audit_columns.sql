-- Feature admin-core-v2 (2026-12-02): mọi entity kế thừa AuditEntity → mọi bảng có
--   created_at timestamptz, updated_at timestamptz, created_by int, updated_by int.
-- Chỉ THÊM cột còn thiếu (ADD COLUMN IF NOT EXISTS) và ĐỔI TÊN cột audit lệch chuẩn; không đổi kiểu cột đã có
-- (vd products.created_at vẫn là timestamp without time zone — chỉ lệch ở schema:log, chạy bình thường).
-- Không đổi khoá chính bảng cũ. Bảng images đã có đủ cột (20261202_images_product_detail_cleanup.sql).
-- Chạy sau 20261202_images_product_detail_cleanup.sql, chạy lại được:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/20261202_audit_columns.sql
-- Rollback: scripts/sql/20261202_audit_columns.down.sql
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.rename_col(t text, c_from text, c_to text) RETURNS void AS $$
BEGIN
  IF to_regclass('public.' || quote_ident(t)) IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = c_from)
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = c_to) THEN
    EXECUTE format('ALTER TABLE public.%I RENAME COLUMN %I TO %I', t, c_from, c_to);
  END IF;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION pg_temp.add_audit(t text) RETURNS void AS $$
BEGIN
  IF to_regclass('public.' || quote_ident(t)) IS NULL THEN
    RAISE NOTICE 'Bỏ qua: bảng % không tồn tại', t;
    RETURN;
  END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now()', t);
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()', t);
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS created_by int NULL', t);
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_by int NULL', t);
END $$ LANGUAGE plpgsql;

DO $$
BEGIN
  -- 1) cột audit đặt tên lệch chuẩn → tên chuẩn
  PERFORM pg_temp.rename_col('customer_services', 'createdAt', 'created_at');
  PERFORM pg_temp.rename_col('customer_services', 'updatedAt', 'updated_at');
  PERFORM pg_temp.rename_col('feedback', 'createdAt', 'created_at');
  PERFORM pg_temp.rename_col('inventory_transfers', 'created_by_id', 'created_by');
  PERFORM pg_temp.rename_col('policies', 'createdAt', 'created_at');
  PERFORM pg_temp.rename_col('policies', 'updatedAt', 'updated_at');
  PERFORM pg_temp.rename_col('paymentpolicy', 'createdAt', 'created_at');
  PERFORM pg_temp.rename_col('paymentpolicy', 'updatedAt', 'updated_at');
  PERFORM pg_temp.rename_col('prizes', 'createdAt', 'created_at');

  -- 2) thêm cột còn thiếu
  PERFORM pg_temp.add_audit('addresses');
  PERFORM pg_temp.add_audit('admin_activity_logs');
  PERFORM pg_temp.add_audit('attribute_options');
  PERFORM pg_temp.add_audit('attributes');
  PERFORM pg_temp.add_audit('banners');
  PERFORM pg_temp.add_audit('cart_items');
  PERFORM pg_temp.add_audit('carts');
  PERFORM pg_temp.add_audit('categories');
  PERFORM pg_temp.add_audit('category_attributes');
  PERFORM pg_temp.add_audit('chatbot_nodes');
  PERFORM pg_temp.add_audit('chatbot_options');
  PERFORM pg_temp.add_audit('customer_services');
  PERFORM pg_temp.add_audit('feedback');
  PERFORM pg_temp.add_audit('inventory_batches');
  PERFORM pg_temp.add_audit('inventory_daily_snapshot');
  PERFORM pg_temp.add_audit('inventory_issue_items');
  PERFORM pg_temp.add_audit('inventory_issues');
  PERFORM pg_temp.add_audit('inventory_platform_links');
  PERFORM pg_temp.add_audit('inventory_platform_ops');
  PERFORM pg_temp.add_audit('inventory_platform_order_allocations');
  PERFORM pg_temp.add_audit('inventory_receipt_items');
  PERFORM pg_temp.add_audit('inventory_receipts');
  PERFORM pg_temp.add_audit('inventory_transactions');
  PERFORM pg_temp.add_audit('inventory_transfer_items');
  PERFORM pg_temp.add_audit('inventory_transfers');
  PERFORM pg_temp.add_audit('order_items');
  PERFORM pg_temp.add_audit('orders');
  PERFORM pg_temp.add_audit('page_views');
  PERFORM pg_temp.add_audit('participants');
  PERFORM pg_temp.add_audit('paymentpolicy');
  PERFORM pg_temp.add_audit('permissions');
  PERFORM pg_temp.add_audit('policies');
  PERFORM pg_temp.add_audit('prizes');
  PERFORM pg_temp.add_audit('product_detail_attribute_values');
  PERFORM pg_temp.add_audit('product_detail_inventory');
  PERFORM pg_temp.add_audit('product_detail_prices');
  PERFORM pg_temp.add_audit('product_details');
  PERFORM pg_temp.add_audit('product_units');
  PERFORM pg_temp.add_audit('products');
  PERFORM pg_temp.add_audit('promotion_applicability');
  PERFORM pg_temp.add_audit('promotion_banners');
  PERFORM pg_temp.add_audit('promotions');
  PERFORM pg_temp.add_audit('roles');
  PERFORM pg_temp.add_audit('suppliers');
  PERFORM pg_temp.add_audit('system_settings');
  PERFORM pg_temp.add_audit('user_permissions');
  PERFORM pg_temp.add_audit('user_profile_business');
  PERFORM pg_temp.add_audit('user_profile_individual');
  PERFORM pg_temp.add_audit('users');
  PERFORM pg_temp.add_audit('warehouses');
END $$;

COMMIT;
