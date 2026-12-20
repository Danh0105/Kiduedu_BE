-- Chạy bằng role kidoedu_owner (deploy.sh). Thêm 95 sản phẩm "giá liên hệ" (dụng cụ vệ sinh, đồ gia dụng, văn phòng phẩm).
--  KHÔNG tạo dòng product_detail_prices: không có giá = storefront hiện "Liên hệ", checkout từ chối.
--  Danh mục gốc thiếu thì tạo; slug đã tồn tại thì bỏ qua (chạy lại được; products.slug không có unique nên kiểm tra bằng NOT EXISTS). Đơn vị tính mặc định: pcs.
--  products.status = 4 (hiển thị, không gắn cờ mới / nổi bật).
BEGIN;

CREATE TEMP TABLE import_products (category_name text, name text, slug text) ON COMMIT DROP;
INSERT INTO import_products VALUES
  ('Dụng cụ vệ sinh', 'Chổi sắt chà rong rêu', 'choi-sat-cha-rong-reu'),
  ('Dụng cụ vệ sinh', 'Chổi nhựa quét nhà lông mềm', 'choi-nhua-quet-nha-long-mem'),
  ('Dụng cụ vệ sinh', 'Chổi cước nhựa', 'choi-cuoc-nhua'),
  ('Dụng cụ vệ sinh', 'Bông lau nhà thay thế', 'bong-lau-nha-thay-the'),
  ('Dụng cụ vệ sinh', 'Bàn chải chà rửa xe', 'ban-chai-cha-rua-xe'),
  ('Dụng cụ vệ sinh', 'Bàn chải mini chà giày đa năng', 'ban-chai-mini-cha-giay-da-nang'),
  ('Dụng cụ vệ sinh', 'Thùng rác inox tròn', 'thung-rac-inox-tron'),
  ('Dụng cụ vệ sinh', 'Thùng rác mini', 'thung-rac-mini'),
  ('Dụng cụ vệ sinh', 'Cây chà sàn cầm tay', 'cay-cha-san-cam-tay'),
  ('Dụng cụ vệ sinh', 'Chổi quét nước', 'choi-quet-nuoc'),
  ('Dụng cụ vệ sinh', 'Chổi quét trần nhà', 'choi-quet-tran-nha'),
  ('Dụng cụ vệ sinh', 'Găng tay cao su', 'gang-tay-cao-su'),
  ('Dụng cụ vệ sinh', 'Thảm lau chân', 'tham-lau-chan'),
  ('Dụng cụ vệ sinh', 'Ky hốt rác inox', 'ky-hot-rac-inox'),
  ('Dụng cụ vệ sinh', 'Cây lau nhà', 'cay-lau-nha'),
  ('Dụng cụ vệ sinh', 'Cây lau nhà công nghiệp', 'cay-lau-nha-cong-nghiep'),
  ('Dụng cụ vệ sinh', 'Cây chà sàn nhà tắm', 'cay-cha-san-nha-tam'),
  ('Dụng cụ vệ sinh', 'Chổi quét nhà', 'choi-quet-nha'),
  ('Dụng cụ vệ sinh', 'Ky hốt rác nhựa cán dài', 'ky-hot-rac-nhua-can-dai'),
  ('Dụng cụ vệ sinh', 'Ky hốt rác nhựa cán ngắn', 'ky-hot-rac-nhua-can-ngan'),
  ('Dụng cụ vệ sinh', 'Ky hốt rác nhựa', 'ky-hot-rac-nhua'),
  ('Dụng cụ vệ sinh', 'Bộ lau nhà 360 độ', 'bo-lau-nha-360-do'),
  ('Dụng cụ vệ sinh', 'Chổi cán nhựa', 'choi-can-nhua'),
  ('Dụng cụ vệ sinh', 'Chổi chà', 'choi-cha'),
  ('Dụng cụ vệ sinh', 'Chổi bông cỏ quét nhà', 'choi-bong-co-quet-nha'),
  ('Dụng cụ vệ sinh', 'Cây đẩy nước', 'cay-day-nuoc'),
  ('Dụng cụ vệ sinh', 'Cây lau nhà vắt tay', 'cay-lau-nha-vat-tay'),
  ('Dụng cụ vệ sinh', 'Cây gạt nước', 'cay-gat-nuoc'),
  ('Dụng cụ vệ sinh', 'Bông lau nhà 360 độ', 'bong-lau-nha-360-do'),
  ('Đồ gia dụng', 'Chiếu cói', 'chieu-coi'),
  ('Đồ gia dụng', 'Bàn nhựa', 'ban-nhua'),
  ('Đồ gia dụng', 'Ghế nhựa', 'ghe-nhua'),
  ('Đồ gia dụng', 'Kệ giày dép', 'ke-giay-dep'),
  ('Đồ gia dụng', 'Ghế nhựa vuông lùn', 'ghe-nhua-vuong-lun'),
  ('Đồ gia dụng', 'Khay nhựa tròn úp ly cao cấp', 'khay-nhua-tron-up-ly-cao-cap'),
  ('Dụng cụ vệ sinh', 'Nước rửa chén Sunlight trà xanh 750g', 'nuoc-rua-chen-sunlight-tra-xanh-750g'),
  ('Dụng cụ vệ sinh', 'Túi rửa chén Sunlight Thiên Nhiên 1.9L', 'tui-rua-chen-sunlight-thien-nhien-19l'),
  ('Dụng cụ vệ sinh', 'Nước lau sàn Sunlight Tinh Dầu Thảo Mộc Can lớn 3.6kg', 'nuoc-lau-san-sunlight-tinh-dau-thao-moc-can-lon-36kg'),
  ('Dụng cụ vệ sinh', 'Nước lau sàn Sunlight Tinh Dầu Thảo Mộc Can lớn 9kg', 'nuoc-lau-san-sunlight-tinh-dau-thao-moc-can-lon-9kg'),
  ('Dụng cụ vệ sinh', 'Bột giặt Surf Hương Nước Hoa (Bịch 2.2kg)', 'bot-giat-surf-huong-nuoc-hoa-bich-22kg'),
  ('Dụng cụ vệ sinh', 'Bột giặt OMO Toàn Diện 9kg', 'bot-giat-omo-toan-dien-9kg'),
  ('Dụng cụ vệ sinh', 'Bột giặt OMO Toàn Diện 5.5kg', 'bot-giat-omo-toan-dien-55kg'),
  ('Dụng cụ vệ sinh', 'Vim tẩy bồn cầu (vệ sinh xanh chai 880ml)', 'vim-tay-bon-cau-ve-sinh-xanh-chai-880ml'),
  ('Dụng cụ vệ sinh', 'Nước tẩy javen', 'nuoc-tay-javen'),
  ('Dụng cụ vệ sinh', 'Nước lau kính gift sắc biển 540ml', 'nuoc-lau-kinh-gift-sac-bien-540ml'),
  ('Dụng cụ vệ sinh', 'Nước rửa tay Lifeboy 400g', 'nuoc-rua-tay-lifeboy-400g'),
  ('Dụng cụ vệ sinh', 'Giấy vuông ăn Cherry 12cm x 12cm loại mịn', 'giay-vuong-an-cherry-12cm-x-12cm-loai-min'),
  ('Dụng cụ vệ sinh', 'Giấy cuộn vệ sinh Pulppy (10 cuộn/cây)', 'giay-cuon-ve-sinh-pulppy-10-cuoncay'),
  ('Dụng cụ vệ sinh', 'Bao rác lớn có quai xách size 50', 'bao-rac-lon-co-quai-xach-size-50'),
  ('Dụng cụ vệ sinh', 'Giấy cuộn vệ sinh Jumbo pulppy 1 kí', 'giay-cuon-ve-sinh-jumbo-pulppy-1-ki'),
  ('Dụng cụ vệ sinh', 'Nước lau inox Sumo', 'nuoc-lau-inox-sumo'),
  ('Văn phòng phẩm', 'Giấy in Excel (các loại)', 'giay-in-excel-cac-loai'),
  ('Văn phòng phẩm', 'Hồ khô (các loại)', 'ho-kho-cac-loai'),
  ('Văn phòng phẩm', 'Hồ nước (các loại)', 'ho-nuoc-cac-loai'),
  ('Văn phòng phẩm', 'Kẹp bướm (các loại)', 'kep-buom-cac-loai'),
  ('Văn phòng phẩm', 'Kéo (các loại)', 'keo-cac-loai'),
  ('Văn phòng phẩm', 'Lưỡi dao lớn SDI 1404', 'luoi-dao-lon-sdi-1404'),
  ('Văn phòng phẩm', 'Lưỡi dao trung SDI 1403', 'luoi-dao-trung-sdi-1403'),
  ('Văn phòng phẩm', 'Lưỡi dao lớn UNC', 'luoi-dao-lon-unc'),
  ('Văn phòng phẩm', 'Lưỡi dao nhỏ UNC', 'luoi-dao-nho-unc'),
  ('Văn phòng phẩm', 'Bấm kim số 3 (các loại)', 'bam-kim-so-3-cac-loai'),
  ('Văn phòng phẩm', 'Bấm kim số 10 (các loại)', 'bam-kim-so-10-cac-loai'),
  ('Văn phòng phẩm', 'Gỡ kim (các loại)', 'go-kim-cac-loai'),
  ('Văn phòng phẩm', 'Kim bấm số 3 (các loại)', 'kim-bam-so-3-cac-loai'),
  ('Văn phòng phẩm', 'Kim bấm số 10 (các loại)', 'kim-bam-so-10-cac-loai'),
  ('Văn phòng phẩm', 'Bấm kim số lớn (các loại)', 'bam-kim-so-lon-cac-loai'),
  ('Văn phòng phẩm', 'Bấm lỗ Eagle 837', 'bam-lo-eagle-837'),
  ('Văn phòng phẩm', 'Bấm lỗ Gstar 957', 'bam-lo-gstar-957'),
  ('Văn phòng phẩm', 'Bấm lỗ W.Trio 912 chính hãng', 'bam-lo-wtrio-912-chinh-hang'),
  ('Văn phòng phẩm', 'Bấm lỗ Kw.Trio 978 (30 tờ)', 'bam-lo-kwtrio-978-30-to'),
  ('Văn phòng phẩm', 'Bấm lỗ Kw.Trio 978 (30 tờ) chính hãng', 'bam-lo-kwtrio-978-30-to-chinh-hang'),
  ('Văn phòng phẩm', 'Bấm lỗ W.Trio 952 (150 tờ)', 'bam-lo-wtrio-952-150-to'),
  ('Văn phòng phẩm', 'Kẹp giấy (các loại)', 'kep-giay-cac-loai'),
  ('Văn phòng phẩm', 'Mực dấu (các loại)', 'muc-dau-cac-loai'),
  ('Văn phòng phẩm', 'Bảng tên cứng', 'bang-ten-cung'),
  ('Văn phòng phẩm', 'Bảng tên da', 'bang-ten-da'),
  ('Văn phòng phẩm', 'Bảng tên dẻo (các loại)', 'bang-ten-deo-cac-loai'),
  ('Văn phòng phẩm', 'Dây đeo đầu kẹp sắt', 'day-deo-dau-kep-sat'),
  ('Văn phòng phẩm', 'Dây đeo đầu móc xoay lớn', 'day-deo-dau-moc-xoay-lon'),
  ('Văn phòng phẩm', 'Dây đeo đầu móc xoay nhỏ', 'day-deo-dau-moc-xoay-nho'),
  ('Văn phòng phẩm', 'Dây đeo lụa lớn móc xoay', 'day-deo-lua-lon-moc-xoay'),
  ('Văn phòng phẩm', 'Dây đeo lụa nhỏ móc xoay', 'day-deo-lua-nho-moc-xoay'),
  ('Văn phòng phẩm', 'Kẹp thẻ nhựa vàng', 'kep-the-nhua-vang'),
  ('Văn phòng phẩm', 'Kẹp thẻ sắt', 'kep-the-sat'),
  ('Văn phòng phẩm', 'Pin 2A (các loại)', 'pin-2a-cac-loai'),
  ('Văn phòng phẩm', 'Pin 3A (các loại)', 'pin-3a-cac-loai'),
  ('Văn phòng phẩm', 'Pin đại (các loại)', 'pin-dai-cac-loai'),
  ('Văn phòng phẩm', 'Pin máy tính AG10-AG13', 'pin-may-tinh-ag10-ag13'),
  ('Văn phòng phẩm', 'Pin tiểu AA con Ó', 'pin-tieu-aa-con-o'),
  ('Văn phòng phẩm', 'Pin trung C Panasonic', 'pin-trung-c-panasonic'),
  ('Văn phòng phẩm', 'Pin vuông 9 (các loại)', 'pin-vuong-9-cac-loai'),
  ('Văn phòng phẩm', 'Súng bắn keo lớn', 'sung-ban-keo-lon'),
  ('Văn phòng phẩm', 'Súng bắn keo nhỏ', 'sung-ban-keo-nho'),
  ('Văn phòng phẩm', 'Keo súng lớn dạng que', 'keo-sung-lon-dang-que'),
  ('Văn phòng phẩm', 'Keo súng nhỏ dạng que', 'keo-sung-nho-dang-que');

INSERT INTO public.categories (category_name, sort_order)
SELECT n.category_name,
       (SELECT COALESCE(max(sort_order), -1) FROM public.categories WHERE parent_category_id IS NULL)
         + row_number() OVER (ORDER BY n.category_name)
  FROM (SELECT DISTINCT category_name FROM import_products) n
 WHERE NOT EXISTS (SELECT 1 FROM public.categories c
                    WHERE c.parent_category_id IS NULL AND lower(btrim(c.category_name)) = lower(n.category_name));

WITH created AS (
  INSERT INTO public.products (product_name, slug, status, category_id)
  SELECT i.name, i.slug, 4,
         (SELECT min(c.category_id) FROM public.categories c
           WHERE c.parent_category_id IS NULL AND lower(btrim(c.category_name)) = lower(i.category_name))
    FROM import_products i
   WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.slug = i.slug)
  RETURNING product_id, product_name
)
INSERT INTO public.product_details (product_id, name, status, specs, unit_id, tracking_type, allocation_strategy, require_expiry)
SELECT product_id, product_name, 1, '{}'::jsonb,
       (SELECT unit_id FROM public.product_units WHERE code = 'pcs'), 'BATCH', 'FIFO', false
  FROM created;

COMMIT;
