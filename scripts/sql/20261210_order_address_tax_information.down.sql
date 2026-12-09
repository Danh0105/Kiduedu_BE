-- Rollback 20261210_order_address_tax_information.sql (mất dữ liệu tax_information ngoài bản mặc định).
BEGIN;
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS company_name varchar(255),
  ADD COLUMN IF NOT EXISTS tax_id varchar(20),
  ADD COLUMN IF NOT EXISTS invoice_email varchar(100);
UPDATE public.customers c SET company_name = t.name, tax_id = t.tax_code, invoice_email = t.email
FROM public.tax_information t WHERE t.customer_id = c.id AND t.is_default AND t.buyer_type = 'company';

ALTER TABLE public.orders
  DROP COLUMN IF EXISTS tax_information_id, DROP COLUMN IF EXISTS invoice_buyer_type,
  DROP COLUMN IF EXISTS invoice_name, DROP COLUMN IF EXISTS invoice_tax_code,
  DROP COLUMN IF EXISTS invoice_address, DROP COLUMN IF EXISTS invoice_email,
  DROP COLUMN IF EXISTS invoice_buyer_name;
DROP TABLE IF EXISTS public.tax_information;

CREATE TABLE IF NOT EXISTS public.addresses (
  address_id serial PRIMARY KEY,
  full_name varchar(100) NOT NULL, phone_number varchar(20) NOT NULL,
  street varchar(255) NOT NULL, ward varchar(100) NOT NULL,
  district varchar(100) NOT NULL, city varchar(100) NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int, updated_by int,
  tmp_order_id int
);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS shipping_address_id int;
INSERT INTO public.addresses (full_name, phone_number, street, ward, district, city, tmp_order_id)
SELECT COALESCE(recipient_name, ''), COALESCE(recipient_phone, ''), COALESCE(full_address, ''),
       COALESCE(ward, ''), COALESCE(district, ''), COALESCE(city, ''), id
FROM public.orders WHERE full_address IS NOT NULL;
UPDATE public.orders o SET shipping_address_id = a.address_id FROM public.addresses a WHERE a.tmp_order_id = o.id;
ALTER TABLE public.addresses DROP COLUMN tmp_order_id;
ALTER TABLE public.orders ADD CONSTRAINT fk_orders_shipping_address
  FOREIGN KEY (shipping_address_id) REFERENCES public.addresses(address_id);
ALTER TABLE public.orders
  DROP COLUMN IF EXISTS recipient_name, DROP COLUMN IF EXISTS recipient_phone,
  DROP COLUMN IF EXISTS full_address, DROP COLUMN IF EXISTS ward,
  DROP COLUMN IF EXISTS district, DROP COLUMN IF EXISTS city;
COMMIT;
