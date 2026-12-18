-- Chạy bằng role kidoedu_owner (deploy.sh). Trang sản xuất manufacturing.kidoedu.edu.vn. Chạy lại được.
--  Role RD: R&D lập công thức, định lượng sản phẩm (BOM) và gửi duyệt; ADMIN duyệt.
--  Danh mục gốc "Vật tư": sản phẩm thuộc danh mục này (và danh mục con) được dùng làm vật tư trong công thức, vẫn đăng bán được.
BEGIN;

INSERT INTO public.roles (name, description)
SELECT 'RD', 'R&D: lập công thức, định lượng sản phẩm'
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE lower(name) = 'rd');

INSERT INTO public.categories (category_name, description)
SELECT 'Vật tư', 'Nguyên vật liệu dùng trong công thức sản xuất'
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE category_name = 'Vật tư' AND parent_category_id IS NULL);

COMMIT;
