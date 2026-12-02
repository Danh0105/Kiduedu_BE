-- Role STORE cho chủ cửa hàng (store.kidoedu.edu.vn): xem / thêm / sửa / xoá sản phẩm của chính mình.
-- Phạm vi "của chính mình" do code kiểm (created_by = user; admin xem hết). Chạy lại được.
BEGIN;
INSERT INTO public.roles (name, description)
SELECT 'STORE', 'Chủ cửa hàng: quản lý sản phẩm của mình'
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE lower(name) = 'store');

INSERT INTO public.permissions (code, description)
SELECT v.code, v.description
  FROM (VALUES ('product.create', 'Tạo sản phẩm'),
               ('product.read', 'Xem danh sách sản phẩm (admin)'),
               ('product.update', 'Sửa sản phẩm / product detail'),
               ('product.delete', 'Xoá / ẩn sản phẩm')) AS v(code, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.code = v.code);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p ON p.code IN ('product.create', 'product.read', 'product.update', 'product.delete')
 WHERE lower(r.name) = 'store'
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);
COMMIT;
