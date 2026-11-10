# Kiến trúc hiện trạng — Audit

> **Ngày:** 2026-11-09 · **Phạm vi:** `src/` · **Dữ liệu:** import graph, route map, file inventory

## 1. Kết luận chính

| Hạng mục | Hiện trạng | Mức |
|---|---|---|
| Kết nối DB | PostgreSQL + TypeORM thuần | ✅ |
| Kiểu kiến trúc | Modular monolith, gần đúng Feature-Based | ✅ |
| Coupling nội bộ module | Thấp — mỗi feature tự quản controller/service/entity/repository | ✅ |
| Coupling giữa module | Trung bình — hub `inventory`, `product-variant`, `order` | ⚠️ |
| Chia tách domain DDD | Chưa — thiếu Domain Events, Aggregate, Anti-Corruption Layer | ❌ |
| Đường dẫn controller | Hỗn hợp: có module nested (`order/delivery/...`), có module phẳng (`gpt/openai`) | ⚠️ |

## 2. Coupling chính xác (đã kiểm chứng)

- **Hub `inventory` (2 chiều):** 7 export `ProductVariantInventory` ra inventory-receipt/transfer/…, 4 import ngược lại. Đây là coupling thật sự duy nhất cần xử lý ưu tiên.
- **Hub `order`:** 1 chiều — bị statistics(4), momo(2), users(1), promotions(1) import. Ổn định, không cần tách ngay.
- **`auth -> users`:** 1 chiều (2 import), không đảo ngược.
- **`order <-> delivery`:** không có import 2 chiều (0/0) — chúng giao tiếp qua API/DB, không qua code.

## 3. Điểm yếu về maintainability

1. **Không có Domain Events** — mọi thay đổi nghiệp vụ đều là lời gọi service trực tiếp → chuỗi `checkout -> order -> stock -> delivery` khó mở rộng.
2. **Thiếu Aggregate root rõ ràng** — entity bị import tự do giữa module (VD: `ProductVariantInventory` bị 7 nơi dùng).
3. **Controller nested lộn xộn** — `src/order/delivery/delivery.controller.ts` dùng prefix `deliveries` phẳng, nhưng đường dẫn file lại lồng vào `order/` → khó đoán khi mở rộng.
4. **Naming không thống nhất** — `ProductVariantService`, `ProductVariantsService` (2 tên gần giống), `config.service.ts` vs `app-config.service.ts`.

## 4. Khuyến nghị

1. **[Ưu tiên 1]** Tách interface `InventoryPort` cho hub `inventory` — receipt/transfer/transactions chỉ phụ thuộc interface, không phụ thuộc entity.
2. **[Ưu tiên 2]** Tổ chức lại `order/delivery` thành `deliveries/` module phẳng để khớp pattern phần còn lại.
3. **[Ưu tiên 3]** Thêm Domain Events (`EventEmitter2`) cho luồng checkout -> stock -> delivery để giảm coupling trực tiếp.
4. **[Ưu tiên 4]** Chuẩn hoá tên service theo 1 convention (chỉ 1: `XxxService`).
