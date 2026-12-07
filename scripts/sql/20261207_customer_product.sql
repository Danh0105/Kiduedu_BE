-- Chạy bằng role kidoedu_owner (deploy.sh). Sản phẩm khách hàng đã xem (thay cho lưu ở trình duyệt).
--  Mỗi (khách, sản phẩm) một dòng: số lần xem + lần đầu xem + lần cuối số lần xem được cập nhật.
--  Chỉ ghi cho khách có tài khoản (role CUSTOMER); khách vãng lai không ghi.
BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_product (
  customer_id int NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  product_id int NOT NULL REFERENCES public.products(product_id) ON DELETE CASCADE,
  view_count int NOT NULL DEFAULT 1 CHECK (view_count > 0),
  first_viewed_at timestamptz NOT NULL DEFAULT now(),
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, product_id)
);
COMMENT ON TABLE public.customer_product IS 'Sản phẩm khách đã xem';
COMMENT ON COLUMN public.customer_product.view_count IS 'Số lần xem (mở lại trong 30 phút không cộng thêm)';
COMMENT ON COLUMN public.customer_product.last_viewed_at IS 'Thời điểm cập nhật số lần xem gần nhất';

CREATE INDEX IF NOT EXISTS customer_product_recent_idx
  ON public.customer_product (customer_id, last_viewed_at DESC);
CREATE INDEX IF NOT EXISTS customer_product_product_idx ON public.customer_product (product_id);

COMMIT;
