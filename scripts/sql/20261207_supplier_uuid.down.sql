-- Rollback 20261207_supplier_uuid.sql: supplier_id uuid → int (đánh số lại theo created_at, KHÔNG giữ số cũ).
BEGIN;

DO $$
DECLARE
  fk record;
  t text;
  refs text[] := '{}';
BEGIN
  IF (SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'suppliers' AND column_name = 'supplier_id') <> 'uuid' THEN
    RETURN;
  END IF;
  FOR fk IN SELECT conrelid::regclass AS tbl, conname FROM pg_constraint
             WHERE contype = 'f' AND confrelid = 'public.suppliers'::regclass LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tbl, fk.conname);
  END LOOP;

  CREATE SEQUENCE IF NOT EXISTS public.suppliers_supplier_id_seq;
  ALTER TABLE public.suppliers ADD COLUMN supplier_int int;
  UPDATE public.suppliers s SET supplier_int = n.rn
    FROM (SELECT supplier_id, row_number() OVER (ORDER BY created_at, supplier_id) AS rn FROM public.suppliers) n
   WHERE n.supplier_id = s.supplier_id;

  FOR t IN SELECT table_name FROM information_schema.columns
            WHERE table_schema = 'public' AND column_name = 'supplier_id' AND table_name <> 'suppliers'
              AND data_type = 'uuid' LOOP
    refs := refs || t;
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN supplier_int int', t);
    EXECUTE format('UPDATE public.%I x SET supplier_int = s.supplier_int FROM public.suppliers s
                     WHERE s.supplier_id = x.supplier_id', t);
    EXECUTE format('DROP INDEX IF EXISTS public.%I', t || '_supplier_id_idx');
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN supplier_id', t);
    EXECUTE format('ALTER TABLE public.%I RENAME COLUMN supplier_int TO supplier_id', t);
  END LOOP;

  ALTER TABLE public.suppliers DROP COLUMN supplier_id;
  ALTER TABLE public.suppliers RENAME COLUMN supplier_int TO supplier_id;
  ALTER TABLE public.suppliers ALTER COLUMN supplier_id SET NOT NULL;
  ALTER TABLE public.suppliers ALTER COLUMN supplier_id SET DEFAULT nextval('public.suppliers_supplier_id_seq');
  ALTER SEQUENCE public.suppliers_supplier_id_seq OWNED BY public.suppliers.supplier_id;
  PERFORM setval('public.suppliers_supplier_id_seq', COALESCE((SELECT max(supplier_id) FROM public.suppliers), 0) + 1, false);
  ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_pkey PRIMARY KEY (supplier_id);

  FOREACH t IN ARRAY refs LOOP
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (supplier_id) REFERENCES public.suppliers(supplier_id)',
                   t, t || '_supplier_id_fkey');
  END LOOP;
END $$;

COMMIT;
