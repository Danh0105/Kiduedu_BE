-- Chạy bằng role kidoedu_owner (deploy.sh). Hết hàng vẫn cho đặt, hẹn ngày giao muộn hơn. Chạy lại được.
BEGIN;
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS backorder_days int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_delivery_at timestamptz;
COMMENT ON COLUMN public.orders.backorder_days IS 'Số ngày hẹn thêm vì lúc đặt không đủ hàng; 0 = đủ hàng';
COMMENT ON COLUMN public.orders.expected_delivery_at IS 'Ngày giao dự kiến lúc đặt (GHN + backorder_days); null = GHN chưa báo được';
COMMIT;
