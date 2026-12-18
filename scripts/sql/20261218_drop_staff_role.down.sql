-- Rollback 20261218_drop_staff_role.sql: tạo lại role STAFF với đúng bộ quyền trước khi xoá.
BEGIN;
INSERT INTO public.roles (name)
SELECT 'STAFF' WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE upper(name) = 'STAFF');
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p ON p.code IN ('inventory.create', 'inventory.read', 'inventory.stocktake', 'order.create', 'order.delete', 'order.read', 'order.update', 'product.create', 'product.delete', 'product.read', 'product.update', 'promotion.create', 'promotion.delete', 'promotion.read', 'promotion.update', 'supplier.create', 'supplier.read', 'supplier.update')
 WHERE upper(r.name) = 'STAFF'
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);
COMMIT;
