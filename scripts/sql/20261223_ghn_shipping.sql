-- Chạy bằng role kidoedu_owner (deploy.sh). Tích hợp Giao Hàng Nhanh (GHN). Chạy lại được.
--  products: cân nặng / kích thước đóng gói của 1 sản phẩm (để tính phí ship).
--  orders.shipping_fee_estimate: phí ship dự kiến lúc đặt; người nhận trả cho shipper, KHÔNG nằm trong total_amount.
--  shipments: vận đơn GHN của đơn hàng; mỗi đơn chỉ có 1 vận đơn chưa huỷ.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS weight_gram int CHECK (weight_gram > 0),
  ADD COLUMN IF NOT EXISTS length_cm int CHECK (length_cm > 0),
  ADD COLUMN IF NOT EXISTS width_cm int CHECK (width_cm > 0),
  ADD COLUMN IF NOT EXISTS height_cm int CHECK (height_cm > 0);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS shipping_fee_estimate int;
COMMENT ON COLUMN public.orders.shipping_fee_estimate IS 'Phí ship GHN dự kiến (người nhận trả shipper, không tính vào total_amount)';

CREATE TABLE IF NOT EXISTS public.shipments (
  id                     serial PRIMARY KEY,
  order_id               int NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  ghn_order_code         varchar(50) NOT NULL UNIQUE,
  client_order_code      varchar(50) NOT NULL UNIQUE,
  status                 varchar(40) NOT NULL DEFAULT 'ready_to_pick',
  reason                 text,
  weight_gram            int NOT NULL,
  length_cm              int NOT NULL,
  width_cm               int NOT NULL,
  height_cm              int NOT NULL,
  cod_amount             int NOT NULL DEFAULT 0,
  fee                    int NOT NULL DEFAULT 0,
  expected_delivery_time timestamptz,
  last_event_at          timestamptz,
  sync_error             text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  created_by             int,
  updated_by             int
);
COMMENT ON TABLE public.shipments IS 'Vận đơn GHN';
COMMENT ON COLUMN public.shipments.sync_error IS 'Lý do không tự chuyển được trạng thái đơn theo GHN; admin cần xử lý';
CREATE INDEX IF NOT EXISTS shipments_order_idx ON public.shipments (order_id);
CREATE UNIQUE INDEX IF NOT EXISTS shipments_one_active_idx ON public.shipments (order_id) WHERE status <> 'cancel';

COMMIT;
