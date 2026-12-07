-- Chạy bằng role kidoedu_owner (deploy.sh). Khoá nhà cung cấp: suppliers.supplier_id int → uuid.
--  Giữ tên cột supplier_id (API vẫn là supplierId, giờ là chuỗi uuid). Bảng vẫn có 4 cột audit (AuditEntity).
--  Mọi cột supplier_id kiểu số ở bảng khác (inventory_receipts…) đổi theo; giá trị không khớp nhà cung cấp nào
--  (vd 0 do luồng đơn hàng cũ ghi) → NULL.
--  Inventory Platform: phiếu nhập mới gửi supplierCode KD-SUP-<uuid>; mã cũ KD-SUP-<số> bên platform giữ nguyên
--  (chỉ còn trên lô / chứng từ cũ).
-- Chạy lại được: bỏ qua nếu supplier_id đã là uuid. Rollback: 20261207_supplier_uuid.down.sql
BEGIN;

DO $$
DECLARE
  fk record;
  t text;
  refs text[] := '{}';
BEGIN
  IF (SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'suppliers' AND column_name = 'supplier_id') = 'uuid' THEN
    RAISE NOTICE 'suppliers.supplier_id đã là uuid, bỏ qua';
    RETURN;
  END IF;

  -- 1. Bỏ mọi FK đang trỏ vào suppliers
  FOR fk IN SELECT conrelid::regclass AS tbl, conname FROM pg_constraint
             WHERE contype = 'f' AND confrelid = 'public.suppliers'::regclass LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tbl, fk.conname);
  END LOOP;

  -- 2. Cấp uuid cho từng nhà cung cấp
  ALTER TABLE public.suppliers ADD COLUMN supplier_uuid uuid NOT NULL DEFAULT gen_random_uuid();

  -- 3. Đổi các cột tham chiếu supplier_id kiểu số ở bảng khác (inventory_receipts…)
  FOR t IN SELECT table_name FROM information_schema.columns
            WHERE table_schema = 'public' AND column_name = 'supplier_id' AND table_name <> 'suppliers'
              AND data_type IN ('integer', 'bigint', 'smallint') LOOP
    refs := refs || t;
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN supplier_uuid uuid', t);
    EXECUTE format('UPDATE public.%I x SET supplier_uuid = s.supplier_uuid FROM public.suppliers s
                     WHERE s.supplier_id = x.supplier_id', t);
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN supplier_id', t);
    EXECUTE format('ALTER TABLE public.%I RENAME COLUMN supplier_uuid TO supplier_id', t);
  END LOOP;

  -- 4. Thay khoá chính (DROP COLUMN kéo theo PK + sequence cũ)
  ALTER TABLE public.suppliers DROP COLUMN supplier_id;
  ALTER TABLE public.suppliers RENAME COLUMN supplier_uuid TO supplier_id;
  ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_pkey PRIMARY KEY (supplier_id);

  -- 5. Gắn lại FK + index
  FOREACH t IN ARRAY refs LOOP
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (supplier_id) REFERENCES public.suppliers(supplier_id)',
                   t, t || '_supplier_id_fkey');
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (supplier_id)', t || '_supplier_id_idx', t);
  END LOOP;
END $$;

COMMIT;
