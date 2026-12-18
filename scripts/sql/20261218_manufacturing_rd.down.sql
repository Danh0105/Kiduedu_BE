-- Gỡ role RD (chỉ khi không còn tài khoản nào dùng) và danh mục "Vật tư" (chỉ khi trống).
BEGIN;
DELETE FROM public.roles r WHERE lower(r.name) = 'rd' AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role_id = r.id);
DELETE FROM public.categories c
 WHERE c.category_name = 'Vật tư' AND c.parent_category_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM public.products p WHERE p.category_id = c.category_id)
   AND NOT EXISTS (SELECT 1 FROM public.categories x WHERE x.parent_category_id = c.category_id);
COMMIT;
