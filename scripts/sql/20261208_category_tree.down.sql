-- Hoàn tác 20261208_category_tree.sql (chạy tay khi cần).
BEGIN;

DELETE FROM public.role_permissions
 WHERE permission_id IN (SELECT id FROM public.permissions WHERE code = 'category.manage');
DELETE FROM public.permissions WHERE code = 'category.manage';

DO $$
BEGIN
  IF to_regclass('public.category_attributes_bak_20261208') IS NOT NULL
     AND to_regclass('public.category_attributes') IS NULL THEN
    ALTER TABLE public.category_attributes_bak_20261208 RENAME TO category_attributes;
  END IF;
END $$;

ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_parent_not_self;
ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_parent_category_id_fkey;
ALTER TABLE public.categories
  ADD CONSTRAINT categories_parent_category_id_fkey
  FOREIGN KEY (parent_category_id) REFERENCES public.categories(category_id) ON DELETE SET NULL;

DROP INDEX IF EXISTS public.categories_parent_sort_idx;
ALTER TABLE public.categories DROP COLUMN IF EXISTS sort_order;

COMMIT;
