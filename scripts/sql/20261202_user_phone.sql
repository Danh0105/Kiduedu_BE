-- Đăng nhập bằng số điện thoại. Giữ NULL cho tài khoản hiện có.
SET client_min_messages = warning;
BEGIN;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS phone_number varchar(20) NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_number_key
  ON public.users (phone_number) WHERE phone_number IS NOT NULL;
COMMIT;
