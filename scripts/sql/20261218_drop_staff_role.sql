-- Bỏ role chung STAFF: mỗi role phải ứng với đúng một công việc / người (quyết định 2026-12-18).
-- Dừng (ROLLBACK) nếu còn tài khoản giữ STAFF: đổi role cho họ trước. Chạy lại được.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users u JOIN public.roles r ON r.id = u.role_id WHERE upper(r.name) = 'STAFF') THEN
    RAISE EXCEPTION 'Còn tài khoản giữ role STAFF, đổi role trước khi xoá';
  END IF;
END $$;
DELETE FROM public.role_permissions WHERE role_id IN (SELECT id FROM public.roles WHERE upper(name) = 'STAFF');
DELETE FROM public.roles WHERE upper(name) = 'STAFF';
COMMIT;
