-- KHÔNG tự chạy. Chỉ đưa schema về như trước 20261204_customers_orders.sql;
-- dữ liệu đơn/khách đã xoá phải khôi phục từ bản backup deploy.sh tạo trước khi chạy.
BEGIN;

ALTER TABLE public.order_items DROP COLUMN IF EXISTS total_amount;
ALTER TABLE public.order_items DROP COLUMN IF EXISTS discount_amount;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS attributes jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS cost_price numeric DEFAULT 0;
ALTER TABLE public.orders DROP COLUMN IF EXISTS customer_id;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'id') THEN
    ALTER TABLE public.orders RENAME COLUMN id TO order_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'order_items' AND column_name = 'id') THEN
    ALTER TABLE public.order_items RENAME COLUMN id TO order_item_id;
  END IF;
END $$;

ALTER TABLE public.addresses ADD COLUMN IF NOT EXISTS "userUserId" int REFERENCES public.users(user_id);

TRUNCATE public.customer_address;
ALTER TABLE public.customer_address DROP COLUMN IF EXISTS customer_id;
ALTER TABLE public.customer_address
  ADD COLUMN IF NOT EXISTS user_id int NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS customer_address_user_id_idx ON public.customer_address (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS customer_address_default_user_id_idx
  ON public.customer_address (user_id) WHERE is_default;

DROP TABLE IF EXISTS public.customers;
DROP TYPE IF EXISTS public.customers_customer_type_enum;

DO $$ BEGIN
  CREATE TYPE public.users_customer_type_enum AS ENUM ('individual', 'business');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS customer_type public.users_customer_type_enum NOT NULL DEFAULT 'individual';

CREATE TABLE IF NOT EXISTS public.user_profile_individual (
  user_id int PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  full_name varchar(50) NOT NULL,
  date_of_birth date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);
CREATE TABLE IF NOT EXISTS public.user_profile_business (
  user_id int PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  company_name varchar(255) NOT NULL,
  tax_id varchar(20) NOT NULL,
  email varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);

COMMIT;
