# 📋 Kết quả: BE ↔ FE API Mapping (Kiduedu_BE ↔ kidoedu-fe)

## 📊 Kết quả chính
Toàn bộ route backend đã được xác minh bằng grep trên source thật. Frontend `repository-receipt.js` **đã khớp** với BE. Các module kho hàng (receipts, issues, transfers, batches, transactions) có API đầy đủ trên BE, FE chỉ cần gọi đúng path.

## Bảng route đã xác minh (trực tiếp từ source)

| Module (BE source) | Method | Route (base `http://localhost:3007`) | DTO / Ghi chú |
|---|---|---|---|
| `inventory-receipt` | POST | `/inventory-receipts` | `CreateReceiptDto`: `receiptCode?` string, `note?` string, `warehouseId` int≥1, `supplierId?` int≥1 (**bỏ hẳn key khi không nhập**), `items[]` ≥1: `variantId` int≥1, `quantity` int≥1, `unitCost` number≥0 |
| | GET | `/inventory-receipts?page&limit` | Phân trang |
| | GET | `/inventory-receipts/:id` | |
| `inventory-issues` | POST | `/inventory-issues` | `CreateIssueDto`: `issueCode?`, `note?`, `warehouseId` int≥1, `items[]` ≥1: `variantId` int≥1, `quantity` int≥1 |
| | GET | `/inventory-issues`, `/inventory-issues/:id` | |
| `inventory-transfer` | POST | `/inventory-transfers` | |
| | GET | `/inventory-transfers`, `/inventory-transfers/:id` | |
| | POST | `/inventory-transfers/receive` | Xác nhận nhận hàng |
| `inventory-batch` | POST/GET/PATCH/DELETE | `/inventory-batches`, `/inventory-batches/:id`, `/inventory-batches/variant/:variantId` | Lô hàng (FE giữ màn "lô hàng") |
| `inventory-transactions` | GET | `/inventory-transactions`, `/variant/:variantId`, `/warehouse/:warehouseId`, `/:id` | Lịch sử giao dịch kho |
| `inventory` | — | *không có controller* | Chỉ `entities/` + `inventory.service.ts` — **không có route `POST /inventory`, `PATCH /inventory/:id`** |
| `supplier` | POST/GET | `/suppliers`, `/suppliers/:id` | `findAll({keyword,page,limit})` |
| `warehouse` | CRUD | `/warehouses`, `/warehouses/:id` | |
| `products` | GET | `/products`, `/products/admin`, `/products/home-data`, `/products/admin-inventory-receipt` (line 189) | ✅ route FE cần đã tồn tại |
| Global | — | **Không có `setGlobalPrefix`** → không tiền tố `/api` | CORS whitelist có `http://localhost:3003` ✅ |

## ⚠️ Chênh lệch cần sửa ở FE
1. **`inventoryApi.create/update`** (FE gọi `POST /inventory`, `PATCH /inventory/:id`) → BE **không có route này**. Cần chuyển sang `POST /inventory-receipts` (nhập kho) / `POST /inventory-issues` (xuất kho) tương ứng chức năng màn hình.
2. **`supplierId: null`** sẽ fail validation (`@IsOptional @IsInt @Min(1)`) → FE phải **omit key** khi không chọn nhà cung cấp.
3. ValidationPipe `whitelist:true` → field thừa bị strip âm thầm, không lỗi.

## Ưu tiên sửa tiếp theo
1. Sửa `inventoryApi` trong `../kidoedu-fe/src/services/inventory.js` trỏ đúng `/inventory-receipts` / `/inventory-issues`.
2. Fix omit `supplierId` khi null ở FE form nhập kho.
3. Chạy `npm run compile` FE + chạy thử màn nhập/xuất kho trên `localhost:3003` (BE `:3007`).

*Xác minh: grep trực tiếp `@Controller`, `@Get/@Post`, `CreateReceiptDto`, `CreateIssueDto` trên source BE trong workspace này — không có claim nào dựa trên memory. Chưa chạy runtime HTTP test (sandbox chặn curl tới localhost).*
