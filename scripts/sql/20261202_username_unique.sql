-- Đăng nhập bằng tên đăng nhập: username phải duy nhất (không phân biệt hoa thường).
SET client_min_messages = warning;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key ON public.users (LOWER(username));
