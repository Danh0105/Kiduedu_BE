# Dependency và mã nguồn bổ sung

Dự án đã build và khởi động được với NestJS 12, TypeORM 1 và Node 24. Các file bị thiếu đã được khôi phục từ lịch sử Git khi có bản phù hợp, hoặc viết bổ sung theo controller/service hiện tại.

## Thay đổi

- Cập nhật dependency và lockfile; giữ TypeScript 6.0.3 vì công cụ lint/test chưa hỗ trợ TypeScript 7, ioredis 5.11.1 theo peer dependency của TypeORM.
- Bổ sung entity, DTO và module cho kho, phiếu nhập/xuất/chuyển, transaction, biến thể, bảng giá, promotion banner và tracking.
- Bổ sung ProductService: tạo/cập nhật/xóa/chi tiết, phân trang, lọc, slug, hình ảnh và biến thể; kiểm tra biến thể/ảnh thuộc đúng sản phẩm trước khi cập nhật.
- Các đường dẫn entity cũ re-export cùng một class ở module mới; danh sách entity tập trung tại `src/database/entities.ts`.
- Quan hệ dùng `Relation<T>` để tương thích cả runtime CommonJS và test ESM.
- InventoryService xử lý biến động trong transaction, khóa theo biến thể/kho, kiểm tra tồn không âm, ghi phiếu và transaction log. Khi hủy đơn, phần hoàn tồn dùng chung transaction với cập nhật đơn.
- Sửa provider/controller chưa được đăng ký của ProductVariantModule, tên quan hệ profile_business, TypeORM exists(), TTL theo milliseconds và route wildcard của Express mới.
- VietinBank chỉ đọc khóa khi thực hiện ký/xác thực. Thiếu cấu hình vẫn từ chối thao tác; không dùng khóa giả hoặc bỏ qua chữ ký.

## Môi trường dev đã chuẩn bị trên máy này

- PostgreSQL 14 tại `127.0.0.1:5432`, database riêng `kiduedu_dev` với tài khoản riêng.
- Redis 8.10.2 tại `127.0.0.1:6380`, service `kiduedu-redis-dev` (systemd transient unit); binary `/usr/local/bin/kiduedu-redis-server`.
- `.env` được tạo với mật khẩu/JWT secret ngẫu nhiên và quyền 600, được Git bỏ qua. Không có thông tin kết nối production.
- HTTP server dùng cổng 3006.

Redis dev được chạy dạng transient unit. Nếu cần khởi động lại sau reboot:

```bash
sudo systemd-run --unit=kiduedu-redis-dev --property=User=redis --property=Group=redis /usr/local/bin/kiduedu-redis-server --bind 127.0.0.1 --port 6380 --dir /var/lib/kiduedu-redis-dev --save '' --appendonly no
npm run start:dev
```

Khi dựng môi trường khác, sao chép `.env.example`, điền cấu hình PostgreSQL/Redis và JWT secret. `npm run db:init:dev` chỉ tạo schema cho **database local trống**, tên kết thúc `_dev` và `NODE_ENV=development`; lệnh từ chối database đã có bảng. Ứng dụng vẫn giữ `synchronize: false`.

## Các giả định cần đối chiếu trước khi dùng database hiện có

- Tồn kho tách theo cặp `(variant_id, warehouse_id)`; không tự chọn kho khi có nhiều vị trí.
- Entity được suy luận theo các trường mà service đang sử dụng. Các cột bổ sung gồm `products.slug`, `products.featured`, `banners.content`, `banners.link_url`, kho/loại phiếu và các bảng kho/tracking/promotion banner.
- Schema dev được tạo từ entity, không nhập dữ liệu kinh doanh hoặc chạy migration cũ có dữ liệu mẫu.
- Khởi tạo dev có thêm extension, trigger và index tìm kiếm từ phần FTS của migration cũ; không lấy phần seed dữ liệu.
- API home-data hiện trả danh sách sản phẩm active có phân trang. Cấu trúc dashboard/home chuyên biệt cần đối chiếu với frontend thực tế.
- Chưa xác minh thanh toán, email và Azure Speech bằng tài khoản thật. Các nghiệp vụ có SQL viết tay sẵn trong repository cần kiểm tra thêm với dữ liệu/schema thực tế trước khi triển khai.
- Với database hiện có, cần tạo và xem lại migration diff trước khi áp dụng các mapping suy luận; không chạy lệnh khởi tạo schema dev lên database đó.

## Kiểm tra

- `npm run build`: qua.
- `npm test -- --runInBand`: qua, 1 test.
- `npm run test:e2e -- --runInBand`: qua, 4 test: HTTP root, phân trang/validation sản phẩm, nhập/xuất và rollback thiếu tồn, tạo biến thể và rollback khi cập nhật biến thể của sản phẩm khác.
- HTTP `/`, `/products` và `/inventory-transactions`: 200.
- `npm ls --depth=0`: qua.
- `npm run typeorm -- schema:log`: chạy được. Diff vẫn có các thay đổi enum/default từ TypeORM và cần review trước khi áp dụng lên database hiện có.
- Audit dependency production ở lượt nâng cấp: 0 lỗ hổng; dependency công cụ phát triển còn cảnh báo. Chưa xử lý toàn bộ lỗi lint có sẵn của repository.
