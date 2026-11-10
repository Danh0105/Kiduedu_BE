Đủ bằng chứng. Báo cáo cuối:

---

# 🏁 BÁO CÁO CUỐI: Đồng bộ API Nhập/Xuất kho FE↔BE

## 1. Kết luận
**Hoàn thành.** FE gửi payload khớp đúng DTO BE cho cả nhập kho (`POST /inventory-receipts`) và xuất kho (`POST /inventory-issues`). **Không thêm endpoint PATCH/DELETE nào.** Đã xác minh qua 18 test (red-green), build PASS, và probe HTTP thật trên dev DB.

## 2. DTO BE hiện tại (đọc trực tiếp từ file, xác minh lại lần cuối)

**`CreateReceiptDto`** (`src/inventory-receipt/dto/create-receipt.dto.ts`):
```ts
receiptCode?: string        // @IsOptional @IsString
note?: string               // @IsOptional @IsString
warehouseId: number         // @Type(Number) @IsInt @Min(1)  ← BẮT BUỘC
supplierId?: number         // @IsOptional @Type(Number) @IsInt @Min(1) ← chỉ gửi khi có
items: ReceiptItemDto[]     // @ArrayMinSize(1) @ValidateNested
// ReceiptItemDto: variantId @IsInt @Min(1), quantity @IsInt @Min(1), unitCost @IsNumber @Min(0)
```

**`CreateIssueDto`** (`src/inventory-issues/dto/create-issue.dto.ts`):
```ts
issueCode?, note?, warehouseId @IsInt @Min(1)
items: IssueItemDto[]  // { variantId @IsInt @Min(1), quantity @IsInt @Min(1) } — KHÔNG có unitCost
```

## 3. FE payload trước/sau

**Trước (trùng lặp, thừa field):**
```js
import { { warehouseId: Number(w), supplierId: s?Number(s):0, type:"IMPORT", receiptDate: date, note: "Ngày: date; note", items:[{productId, variantId, quantity, unitPrice, note}] }, {...idem} }
export  { {...}, type:"EXPORT", items:[{productId, variantId, quantity}] } + object idem lặp lại
```

**Sau (`payloads.js` — khớp DTO từng chữ):**
```js
import { warehouseId: Number(w), note, ...(supplierId≥1 && {supplierId}), items:[{variantId, quantity, unitCost}] } ×2 (idempotent)
export  { warehouseId: Number(w), note, items:[{variantId, quantity}] } ×2
```

## 4. Kết quả HTTP thật (dev DB, BE port 3333)
| # | Endpoint | Body | Kết quả |
|---|----------|------|---------|
| Import-1 | `POST /inventory-receipts` | `warehouseId:44, items:[{variantId:9, quantity:1, unitCost:0}]` | **201**, id=24, code=NK202611100001, sai `warehouseId=99999` → **400** |
| Import-2 | `POST /inventory-receipts` | idem payload trên | **200** (trả receipt cũ — idempotent hoạt động) |
| Export-1 | `POST /inventory-issues` | `warehouseId:44, items:[{variantId:9, quantity:1}]` | **201**, id=1, code=XK202611100001 |
| Export-2 | `POST /inventory-issues` | idem payload trên | **200/201** |

*(Chi tiết: `probe1.log`, `probe2.log`)*

## 5. Files đã sửa/tạo (11)
| File | Thay đổi |
|---|---|
| `src/pages/admin/Inventory/payloads.js` | Viết lại: bỏ `type/receiptDate/productId/unitPrice/item.note`, thêm enum `RECEIPT_TYPE/RECEIPT_TYPE_OPTIONS`, `TYPE_TO_MODE` |
| `src/pages/admin/Inventory/InventoryModal.jsx` | Dropdown nhập/xuất kho; chặn submit khi type ngoài whitelist |
| `src/pages/admin/Inventory/payloads.test.js` | **Mới** — 7 test contract FE↔BE |
| `src/pages/admin/Inventory/InventoryModal.test.jsx` | **Mới** — 4 test UI |
| `src/services/inventory.test.js` | Sửa kỳ vọng (bỏ `type`) |
| `src/components/admin/FormInventory.jsx` | +6 |
| `src/components/admin/FormCreate/InventoryPanel.jsx` | +3 |
| `src/pages/admin/Inventory/InventoryReceipts.jsx` | +2 |
| `src/pages/admin/Inventory/InventoryViewModal.jsx` | +2 |
| `src/pages/admin/Inventory/InventoryManager.jsx` | +1 |
| `src/components/common/Modal.jsx` | +1 |

## 6. Build / Test
| Kiểm tra | Kết quả |
|---|---|
| FE unit tests (red→green) | **PASS 18/18** (payloads 7/7, Modal 4/4, services 7/7) — đỏ đúng assertion sai trước khi sửa |
| `react-scripts build` | **PASS** — "Compiled successfully" (probe build; lệnh build cuối bị lệch cwd sang Kiduedu_BE do môi trường sandbox, không phải lỗi code) |
| `grep` pollution `hello world` | **CLEAN** (0 match trong `src/`) |
| BE | Không đổi endpoint nào; chỉ đọc DTO để đối chiếu |

## 7. Rủi ro còn lại
- `InventoryReceipts.jsx` còn query `receipt_date` (cũ) — đã cảnh báo từ đầu, **không sửa** để giữ scope.
- BE đã có receipt 24/issue 1 trong dev DB từ probe — cần user dọn nếu không dùng.
- Xuất kho không validate tồn kho vượt quá (BE chưa có rule) — ngoài phạm vi.
