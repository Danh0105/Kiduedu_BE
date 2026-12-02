-- Nhà cung cấp theo cửa hàng: quyền supplier.* + index created_by. Chạy lại được.
--   STORE: CRUD nhà cung cấp của chính mình (created_by = user, code kiểm).
--   ADMIN: tất cả; STAFF: xem / thêm / sửa.
--   Nhà cung cấp cũ (created_by NULL) = của Kidoedu (admin/staff), cửa hàng không thấy.
BEGIN;
INSERT INTO public.permissions (code, description)
SELECT v.code, v.description
  FROM (VALUES ('supplier.read', 'Xem nhà cung cấp'),
               ('supplier.create', 'Thêm nhà cung cấp'),
               ('supplier.update', 'Sửa nhà cung cấp'),
               ('supplier.delete', 'Xoá nhà cung cấp')) AS v(code, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.code = v.code);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p
    ON (upper(r.name) IN ('ADMIN', 'STORE') AND p.code IN ('supplier.read', 'supplier.create', 'supplier.update', 'supplier.delete'))
    OR (upper(r.name) = 'STAFF' AND p.code IN ('supplier.read', 'supplier.create', 'supplier.update'))
 WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);

CREATE INDEX IF NOT EXISTS suppliers_created_by_idx ON public.suppliers (created_by);
COMMIT;
