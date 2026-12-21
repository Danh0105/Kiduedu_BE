-- Gỡ 20261221_manufacturing_requests (KHÔNG tự chạy). Sản phẩm vật tư đã tạo từ đề xuất được giữ lại.
BEGIN;
DROP TABLE IF EXISTS public.material_proposals;
DROP TABLE IF EXISTS public.manufacturing_requests;
COMMIT;
