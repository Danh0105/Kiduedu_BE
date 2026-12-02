BEGIN;
DROP INDEX IF EXISTS public.suppliers_created_by_idx;
DELETE FROM public.role_permissions WHERE permission_id IN
  (SELECT id FROM public.permissions WHERE code IN ('supplier.read', 'supplier.create', 'supplier.update', 'supplier.delete'));
DELETE FROM public.permissions WHERE code IN ('supplier.read', 'supplier.create', 'supplier.update', 'supplier.delete');
COMMIT;
