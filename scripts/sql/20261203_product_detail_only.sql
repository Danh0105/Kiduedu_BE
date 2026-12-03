-- Mọi dòng hàng lưu SKU = product_detail_id (không lưu product_id / biến thể rời). Chạy lại được.
--   cart_items: product_id → product_detail_id. Dòng cũ chỉ biết sản phẩm: gán SKU đầu tiên còn bán của sản phẩm
--               (không có SKU nào thì xoá dòng); gộp dòng trùng (giỏ, SKU) bằng cách cộng số lượng.
--   order_items: product_detail_id NOT NULL nếu không còn dòng NULL (còn thì chỉ báo NOTICE, giữ nguyên).
BEGIN;
ALTER TABLE public.cart_items ADD COLUMN IF NOT EXISTS product_detail_id int;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'cart_items' AND column_name = 'product_id') THEN
    EXECUTE $q$
      UPDATE public.cart_items ci
         SET product_detail_id = (
               SELECT d.product_detail_id FROM public.product_details d
                WHERE d.product_id = ci.product_id AND d.deleted_at IS NULL
                ORDER BY (d.status = 1) DESC, d.product_detail_id
                LIMIT 1)
       WHERE ci.product_detail_id IS NULL
    $q$;
  END IF;
END $$;

DELETE FROM public.cart_items WHERE product_detail_id IS NULL;

WITH dup AS (
  SELECT cart_id, product_detail_id, min(cart_item_id) AS keep_id, sum(quantity) AS qty
    FROM public.cart_items
   GROUP BY cart_id, product_detail_id
  HAVING count(*) > 1
)
UPDATE public.cart_items ci SET quantity = dup.qty FROM dup WHERE ci.cart_item_id = dup.keep_id;
DELETE FROM public.cart_items ci USING public.cart_items k
 WHERE ci.cart_id = k.cart_id AND ci.product_detail_id = k.product_detail_id AND ci.cart_item_id > k.cart_item_id;

ALTER TABLE public.cart_items ALTER COLUMN product_detail_id SET NOT NULL;
ALTER TABLE public.cart_items DROP COLUMN IF EXISTS product_id;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cart_items_product_detail_fk') THEN
    ALTER TABLE public.cart_items ADD CONSTRAINT cart_items_product_detail_fk
      FOREIGN KEY (product_detail_id) REFERENCES public.product_details (product_detail_id) ON DELETE CASCADE;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS cart_items_cart_detail_uq ON public.cart_items (cart_id, product_detail_id);

DO $$
DECLARE missing bigint;
BEGIN
  SELECT count(*) INTO missing FROM public.order_items WHERE product_detail_id IS NULL;
  IF missing = 0 THEN
    ALTER TABLE public.order_items ALTER COLUMN product_detail_id SET NOT NULL;
  ELSE
    RAISE NOTICE 'order_items còn % dòng product_detail_id NULL: giữ cột nullable', missing;
  END IF;
END $$;
COMMIT;
