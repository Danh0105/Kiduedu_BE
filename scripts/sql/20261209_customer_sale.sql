-- Chạy bằng role kidoedu_owner (deploy.sh). Sale giới thiệu khách, dùng để tính KPI cho sale. Chạy lại được.
--  customer_sale: khách được sale nào giới thiệu, mỗi khách tối đa 1 sale. created_at = lúc ghi nhận giới thiệu (tính khách mới).
--  orders.sale_id: sale phụ trách đơn, chốt lúc tạo đơn (lấy từ customer_sale); KPI doanh thu / số đơn tính theo cột này.
--  Role SALE: tài khoản sale do admin tạo.
BEGIN;

INSERT INTO public.roles (name, description)
SELECT 'SALE', 'Nhân viên sale: giới thiệu khách, tính KPI theo khách / đơn'
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE lower(name) = 'sale');

CREATE TABLE IF NOT EXISTS public.customer_sale (
  customer_id int PRIMARY KEY REFERENCES public.customers(id) ON DELETE CASCADE,
  sale_id int NOT NULL REFERENCES public.users(user_id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by int,
  updated_by int
);
COMMENT ON TABLE public.customer_sale IS 'Khách hàng được sale nào giới thiệu (mỗi khách 1 sale)';
COMMENT ON COLUMN public.customer_sale.sale_id IS 'users.user_id của tài khoản sale đã giới thiệu khách';
COMMENT ON COLUMN public.customer_sale.created_at IS 'Thời điểm ghi nhận giới thiệu (tính khách mới cho KPI)';
CREATE INDEX IF NOT EXISTS customer_sale_sale_created_idx ON public.customer_sale (sale_id, created_at);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS sale_id int REFERENCES public.users(user_id) ON DELETE SET NULL;
COMMENT ON COLUMN public.orders.sale_id IS 'Sale phụ trách đơn (users.user_id), chốt lúc tạo đơn; dùng tính KPI';
CREATE INDEX IF NOT EXISTS orders_sale_id_order_date_idx
  ON public.orders (sale_id, order_date) WHERE sale_id IS NOT NULL;

COMMIT;
