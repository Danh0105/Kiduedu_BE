-- Rollback cho 20261202_audit_columns.sql: trả lại tên cột cũ. Cột audit mới thêm được GIỮ (code cũ bỏ qua),
-- vì không phân biệt được cột nào có sẵn từ trước. Muốn xoá hẳn thì làm tay theo bảng.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.rename_col(t text, c_from text, c_to text) RETURNS void AS $$
BEGIN
  IF to_regclass('public.' || quote_ident(t)) IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = c_from)
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = c_to) THEN
    EXECUTE format('ALTER TABLE public.%I RENAME COLUMN %I TO %I', t, c_from, c_to);
  END IF;
END $$ LANGUAGE plpgsql;
DO $$
BEGIN
  PERFORM pg_temp.rename_col('customer_services', 'created_at', 'createdAt');
  PERFORM pg_temp.rename_col('customer_services', 'updated_at', 'updatedAt');
  PERFORM pg_temp.rename_col('feedback', 'created_at', 'createdAt');
  PERFORM pg_temp.rename_col('inventory_transfers', 'created_by', 'created_by_id');
  PERFORM pg_temp.rename_col('policies', 'created_at', 'createdAt');
  PERFORM pg_temp.rename_col('policies', 'updated_at', 'updatedAt');
  PERFORM pg_temp.rename_col('paymentpolicy', 'created_at', 'createdAt');
  PERFORM pg_temp.rename_col('paymentpolicy', 'updated_at', 'updatedAt');
  PERFORM pg_temp.rename_col('prizes', 'created_at', 'createdAt');
END $$;
COMMIT;
