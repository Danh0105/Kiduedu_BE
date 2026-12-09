-- Đơn hàng lưu thẳng địa chỉ giao + thông tin xuất hoá đơn (bản chụp lúc đặt), bỏ bảng addresses.
-- Thông tin xuất hoá đơn của khách chuyển từ customers sang bảng tax_information (nhiều bản / khách).
BEGIN;

-- 1. Địa chỉ giao hàng trên đơn
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS recipient_name  varchar(100),
  ADD COLUMN IF NOT EXISTS recipient_phone varchar(20),
  ADD COLUMN IF NOT EXISTS full_address    varchar(500),
  ADD COLUMN IF NOT EXISTS ward            varchar(100),
  ADD COLUMN IF NOT EXISTS district        varchar(100),
  ADD COLUMN IF NOT EXISTS city            varchar(100);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'shipping_address_id') THEN
    UPDATE public.orders o SET
      recipient_name  = a.full_name,
      recipient_phone = a.phone_number,
      full_address    = concat_ws(', ', NULLIF(btrim(a.street), ''), NULLIF(btrim(a.ward), ''),
                                        NULLIF(btrim(a.district), ''), NULLIF(btrim(a.city), '')),
      ward = a.ward, district = a.district, city = a.city
    FROM public.addresses a
    WHERE a.address_id = o.shipping_address_id;
    ALTER TABLE public.orders DROP COLUMN shipping_address_id;
  END IF;
END $$;
DROP TABLE IF EXISTS public.addresses;

-- 2. Thông tin xuất hoá đơn của khách
CREATE TABLE IF NOT EXISTS public.tax_information (
  id          serial PRIMARY KEY,
  customer_id int NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  buyer_type  varchar(20) NOT NULL DEFAULT 'company' CHECK (buyer_type IN ('company', 'individual')),
  name        varchar(255) NOT NULL,          -- tên công ty / họ tên người mua
  tax_code    varchar(14),                    -- MST 10 số, 10 số-3 số (chi nhánh) hoặc 12 số (CCCD)
  address     varchar(500),                   -- địa chỉ đăng ký kinh doanh / thường trú
  email       varchar(100),                   -- email nhận hoá đơn điện tử
  buyer_name  varchar(100),                   -- người mua hàng ghi trên hoá đơn
  is_default  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  int,
  updated_by  int,
  CONSTRAINT tax_information_company_tax_code_chk CHECK (buyer_type <> 'company' OR tax_code IS NOT NULL),
  CONSTRAINT tax_information_tax_code_format_chk
    CHECK (tax_code IS NULL OR tax_code ~ '^([0-9]{10}(-[0-9]{3})?|[0-9]{12})$')
);
CREATE INDEX IF NOT EXISTS tax_information_customer_id_idx ON public.tax_information (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS tax_information_default_customer_idx
  ON public.tax_information (customer_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS tax_information_customer_tax_code_key
  ON public.tax_information (customer_id, tax_code) WHERE tax_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS tax_information_tax_code_idx ON public.tax_information (tax_code);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'customers' AND column_name = 'tax_id') THEN
    INSERT INTO public.tax_information (customer_id, buyer_type, name, tax_code, email, is_default)
    SELECT c.id, 'company', COALESCE(NULLIF(btrim(c.company_name), ''), c.full_name),
           NULLIF(regexp_replace(c.tax_id, '\s', '', 'g'), ''), c.invoice_email, true
    FROM public.customers c
    WHERE regexp_replace(COALESCE(c.tax_id, ''), '\s', '', 'g') ~ '^([0-9]{10}(-[0-9]{3})?|[0-9]{12})$'
    ON CONFLICT DO NOTHING;
    ALTER TABLE public.customers DROP COLUMN IF EXISTS company_name,
                                 DROP COLUMN IF EXISTS tax_id,
                                 DROP COLUMN IF EXISTS invoice_email;
  END IF;
END $$;

-- 3. Thông tin xuất hoá đơn trên đơn (bản chụp; invoice_name IS NOT NULL = khách lấy hoá đơn VAT)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS tax_information_id int REFERENCES public.tax_information(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invoice_buyer_type varchar(20),
  ADD COLUMN IF NOT EXISTS invoice_name       varchar(255),
  ADD COLUMN IF NOT EXISTS invoice_tax_code   varchar(14),
  ADD COLUMN IF NOT EXISTS invoice_address    varchar(500),
  ADD COLUMN IF NOT EXISTS invoice_email      varchar(100),
  ADD COLUMN IF NOT EXISTS invoice_buyer_name varchar(100);

COMMIT;
