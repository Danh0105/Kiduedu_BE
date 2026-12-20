-- Chạy bằng role kidoedu_owner (deploy.sh). Danh mục = một cây trong bảng categories; bỏ category_attributes.
--  1) categories.sort_order: thứ tự giữa các danh mục cùng cha (khởi tạo theo tên).
--  2) FK parent_category_id: SET NULL → RESTRICT (không xoá được cha còn con; BE báo 409 trước).
--  3) Chặn dữ liệu cũ có vòng lặp cha–con.
--  4) category_attributes (cờ trục biến thể / bắt buộc / lọc) không còn dùng: đổi tên làm bản lưu, không xoá dữ liệu.
--  5) Quyền category.manage cho các API ghi danh mục (trước đây mở công khai).
BEGIN;

-- 1) thứ tự
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0;
COMMENT ON COLUMN public.categories.sort_order IS 'Thứ tự giữa các danh mục cùng cha (nhỏ trước)';
UPDATE public.categories c
   SET sort_order = s.rn
  FROM (SELECT category_id,
               (row_number() OVER (PARTITION BY parent_category_id ORDER BY category_name, category_id) - 1)::int AS rn
          FROM public.categories) s
 WHERE s.category_id = c.category_id
   AND NOT EXISTS (SELECT 1 FROM public.categories x WHERE x.sort_order <> 0);  -- chỉ lần đầu
CREATE INDEX IF NOT EXISTS categories_parent_sort_idx
  ON public.categories (parent_category_id, sort_order);

-- 2) FK cha → RESTRICT
DO $$
DECLARE fk text;
BEGIN
  FOR fk IN
    SELECT con.conname FROM pg_constraint con
     WHERE con.conrelid = 'public.categories'::regclass AND con.contype = 'f'
       AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                WHERE attrelid = 'public.categories'::regclass AND attname = 'parent_category_id')]
  LOOP
    EXECUTE format('ALTER TABLE public.categories DROP CONSTRAINT %I', fk);
  END LOOP;
END $$;
ALTER TABLE public.categories
  ADD CONSTRAINT categories_parent_category_id_fkey
  FOREIGN KEY (parent_category_id) REFERENCES public.categories(category_id) ON DELETE RESTRICT;
ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_parent_not_self;
ALTER TABLE public.categories
  ADD CONSTRAINT categories_parent_not_self CHECK (parent_category_id IS DISTINCT FROM category_id);

-- 3) vòng lặp
DO $$
DECLARE bad int;
BEGIN
  WITH RECURSIVE walk(start_id, cur_id, depth) AS (
    SELECT category_id, parent_category_id, 1 FROM public.categories WHERE parent_category_id IS NOT NULL
    UNION ALL
    SELECT w.start_id, c.parent_category_id, w.depth + 1
      FROM walk w JOIN public.categories c ON c.category_id = w.cur_id
     WHERE c.parent_category_id IS NOT NULL AND w.cur_id <> w.start_id AND w.depth < 100
  )
  SELECT count(DISTINCT start_id) INTO bad FROM walk WHERE cur_id = start_id;
  IF bad > 0 THEN
    RAISE EXCEPTION 'categories: % danh mục nằm trong vòng lặp cha–con, sửa parent_category_id trước khi chạy', bad;
  END IF;
END $$;

-- 4) bỏ category_attributes (giữ bản lưu để .down.sql khôi phục)
DO $$
BEGIN
  IF to_regclass('public.category_attributes') IS NOT NULL
     AND to_regclass('public.category_attributes_bak_20261208') IS NULL THEN
    ALTER TABLE public.category_attributes RENAME TO category_attributes_bak_20261208;
  END IF;
END $$;

-- 5) quyền
INSERT INTO public.permissions (code, description)
SELECT 'category.manage', 'Thêm / sửa / sắp xếp / xoá danh mục'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions WHERE code = 'category.manage');

-- cấp cho role đang có product.update (admin + nhân viên quản lý sản phẩm)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT DISTINCT rp.role_id, np.id
  FROM public.role_permissions rp
  JOIN public.permissions p ON p.id = rp.permission_id AND p.code = 'product.update'
  JOIN public.permissions np ON np.code = 'category.manage'
 WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = rp.role_id AND x.permission_id = np.id);

COMMIT;
