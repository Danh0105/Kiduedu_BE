-- Chạy bằng role kidoedu_owner (deploy.sh). Feature customer-split, user duyệt 2026-12-04.
--  1) XOÁ TOÀN BỘ dữ liệu đơn hàng + khách hàng (đưa vào vận hành). deploy.sh đã backup DB trước khi chạy.
--     Không RESTART IDENTITY: đơn mới tiếp tục số cũ để không trùng khoá idempotency
--     kido-order-<id>-ship / -cancel-return đã gửi sang Inventory Platform.
--  2) Bảng customers (hồ sơ khách, tách khỏi users). Bỏ user_profile_individual/business, users.customer_type.
--  3) customer_address thuộc customer_id; addresses (bản chụp địa chỉ của đơn) không còn gắn user.
--  4) orders.order_id → id, order_items.order_item_id → id; orders.customer_id;
--     order_items: + discount_amount, total_amount; − cost_price, attributes.
BEGIN;

/* ---------- 1. Xoá dữ liệu đơn hàng và khách hàng ---------- */
TRUNCATE public.payments, public.order_items, public.orders, public.addresses, public.customer_address,
  public.inventory_platform_order_allocations;

CREATE TEMP TABLE wipe_customer_users ON COMMIT DROP AS
  SELECT u.user_id FROM public.users u
  JOIN public.roles r ON r.id = u.role_id AND r.name = 'CUSTOMER';
DELETE FROM public.cart_items WHERE cart_id IN (
  SELECT c.cart_id FROM public.carts c WHERE c.user_id IN (SELECT user_id FROM wipe_customer_users));
DELETE FROM public.carts WHERE user_id IN (SELECT user_id FROM wipe_customer_users);
DELETE FROM public.user_permissions WHERE user_id IN (SELECT user_id FROM wipe_customer_users);
DROP TABLE IF EXISTS public.user_profile_individual;
DROP TABLE IF EXISTS public.user_profile_business;
DELETE FROM public.users WHERE user_id IN (SELECT user_id FROM wipe_customer_users);

ALTER TABLE public.users DROP COLUMN IF EXISTS customer_type;
DROP TYPE IF EXISTS public.users_customer_type_enum;

/* ---------- 2. customers ---------- */
DO $$ BEGIN
  CREATE TYPE public.customers_customer_type_enum AS ENUM ('individual', 'business');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.customers (
  id serial PRIMARY KEY,
  user_id int REFERENCES public.users(user_id) ON DELETE SET NULL,
  customer_type public.customers_customer_type_enum NOT NULL DEFAULT 'individual',
  full_name varchar(100) NOT NULL,
  phone varchar(20),
  email varchar(100),
  date_of_birth date,
  company_name varchar(255),
  tax_id varchar(20),
  invoice_email varchar(100),
  source varchar(20) NOT NULL DEFAULT 'guest',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);
-- SĐT đã chuẩn hoá 0xxxxxxxxx: mỗi SĐT tối đa một hồ sơ; mỗi tài khoản tối đa một hồ sơ.
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_key ON public.customers (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customers_user_id_key ON public.customers (user_id) WHERE user_id IS NOT NULL;

/* ---------- 3. Sổ địa chỉ + bản chụp địa chỉ ---------- */
ALTER TABLE public.customer_address DROP COLUMN IF EXISTS user_id;
ALTER TABLE public.customer_address
  ADD COLUMN IF NOT EXISTS customer_id int NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE;
COMMENT ON COLUMN public.customer_address.full_name IS 'Tên người nhận hàng';
COMMENT ON COLUMN public.customer_address.phone_number IS 'SĐT người nhận hàng';
CREATE INDEX IF NOT EXISTS customer_address_customer_id_idx ON public.customer_address (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS customer_address_default_customer_id_idx
  ON public.customer_address (customer_id) WHERE is_default;

ALTER TABLE public.addresses DROP COLUMN IF EXISTS "userUserId";

/* ---------- 4. orders / order_items ---------- */
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'order_id') THEN
    ALTER TABLE public.orders RENAME COLUMN order_id TO id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'order_items' AND column_name = 'order_item_id') THEN
    ALTER TABLE public.order_items RENAME COLUMN order_item_id TO id;
  END IF;
END $$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_id int REFERENCES public.customers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS orders_customer_id_idx ON public.orders (customer_id);

ALTER TABLE public.order_items DROP COLUMN IF EXISTS cost_price;
ALTER TABLE public.order_items DROP COLUMN IF EXISTS attributes;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS total_amount numeric(15,2) NOT NULL;

COMMENT ON COLUMN public.order_items.total_amount IS 'quantity * price_per_unit - discount_amount';
COMMENT ON COLUMN public.product_detail_prices.price_type IS 'base | promo | cost (giá vốn, chỉ dùng nội bộ)';

COMMIT;
