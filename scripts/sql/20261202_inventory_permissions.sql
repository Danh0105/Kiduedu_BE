-- Nghiệp vụ kho (feature warehouse-operations): quyền mới + gán cho ADMIN / STAFF. Chạy lại được.
--   inventory.reverse            Đảo (huỷ) chứng từ kho đã ghi sổ           ADMIN
--   inventory.stocktake          Tạo / đếm / gửi phiếu kiểm kê              ADMIN, STAFF
--   inventory.stocktake.approve  Xem chênh lệch, hoàn tất / huỷ kiểm kê     ADMIN
--   inventory.recall             Thu hồi / cách ly / mở lại lô              ADMIN
-- STAFF thêm inventory.read + inventory.create (lập phiếu nhập/xuất/chuyển).
BEGIN;
INSERT INTO public.permissions (code, description)
SELECT v.code, v.description
  FROM (VALUES ('inventory.reverse', 'Đảo chứng từ kho'),
               ('inventory.stocktake', 'Kiểm kê: tạo, đếm, gửi'),
               ('inventory.stocktake.approve', 'Kiểm kê: xem chênh lệch, hoàn tất, huỷ'),
               ('inventory.recall', 'Thu hồi / cách ly lô')) AS v(code, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.code = v.code);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p
    ON (upper(r.name) = 'ADMIN' AND p.code IN ('inventory.reverse', 'inventory.stocktake', 'inventory.stocktake.approve', 'inventory.recall'))
    OR (upper(r.name) = 'STAFF' AND p.code IN ('inventory.read', 'inventory.create', 'inventory.stocktake'))
 WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);
COMMIT;
