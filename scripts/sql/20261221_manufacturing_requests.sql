-- Chạy bằng role kidoedu_owner (deploy.sh). Trang sản xuất: yêu cầu lập công thức + đề xuất vật tư. Chạy lại được.
--  manufacturing_requests: ADMIN lên lệnh cho sản phẩm chưa có công thức → chờ RD lập công thức; duyệt công thức xong thì tạo lệnh.
--  material_proposals: RD đề xuất vật tư mới; sản phẩm (ẩn, danh mục "Vật tư") được tạo cùng lúc để dùng ngay trong công thức nháp.
BEGIN;

CREATE TABLE IF NOT EXISTS public.manufacturing_requests (
  id                    serial PRIMARY KEY,
  output_variant_id     int NOT NULL REFERENCES public.product_details(product_detail_id),
  planned_quantity      numeric(20, 6) NOT NULL CHECK (planned_quantity > 0),
  material_warehouse_id int NOT NULL REFERENCES public.warehouses(warehouse_id),
  output_warehouse_id   int NOT NULL REFERENCES public.warehouses(warehouse_id),
  note                  text,
  status                varchar(16) NOT NULL DEFAULT 'WAITING_BOM' CHECK (status IN ('WAITING_BOM', 'ORDERED', 'CANCELLED')),
  bom_id                varchar(64),
  order_id              varchar(64),
  created_by            int NOT NULL REFERENCES public.users(user_id),
  cancelled_by          int REFERENCES public.users(user_id),
  cancel_reason         text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.manufacturing_requests IS 'Lệnh sản xuất chờ công thức (trang manufacturing). bom_id/order_id là uuid ở manufacturing-services';
CREATE INDEX IF NOT EXISTS manufacturing_requests_status_idx ON public.manufacturing_requests (status, output_variant_id);

CREATE TABLE IF NOT EXISTS public.material_proposals (
  id                 serial PRIMARY KEY,
  name               varchar(255) NOT NULL,
  unit_id            int NOT NULL REFERENCES public.product_units(unit_id),
  specification      text,
  image              text,
  reason             text NOT NULL,
  reference_url      text,
  supplier_reference varchar(255),
  status             varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  review_note        text,
  product_id         int NOT NULL REFERENCES public.products(product_id),
  product_detail_id  int NOT NULL UNIQUE REFERENCES public.product_details(product_detail_id),
  proposed_by        int NOT NULL REFERENCES public.users(user_id),
  reviewed_by        int REFERENCES public.users(user_id),
  reviewed_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.material_proposals IS 'Đề xuất vật tư mới của R&D; ADMIN duyệt / trả lại. Sản phẩm tạo kèm ở trạng thái ẩn';
CREATE INDEX IF NOT EXISTS material_proposals_status_idx ON public.material_proposals (status, proposed_by);

COMMIT;
