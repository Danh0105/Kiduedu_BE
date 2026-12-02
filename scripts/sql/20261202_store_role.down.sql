-- Rollback 20261202_store_role.sql: bỏ role STORE (user đang giữ role này phải đổi role trước).
BEGIN;
DELETE FROM public.role_permissions WHERE role_id IN (SELECT id FROM public.roles WHERE lower(name) = 'store');
DELETE FROM public.roles WHERE lower(name) = 'store' AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role_id = roles.id);
COMMIT;
