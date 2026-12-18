-- Gỡ role RD_STAFF (chỉ khi không còn tài khoản nào dùng).
BEGIN;
DELETE FROM public.roles r WHERE lower(r.name) = 'rd_staff' AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role_id = r.id);
UPDATE public.roles SET description = 'R&D: lập công thức, định lượng sản phẩm' WHERE name = 'RD';
COMMIT;
