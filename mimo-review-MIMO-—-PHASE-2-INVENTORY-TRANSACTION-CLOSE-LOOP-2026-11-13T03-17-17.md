Audit hoàn tất. Dữ liệu đủ để kết luận. Dưới đây là báo cáo.

---

# 📊 Kết quả Audit — 4 luồng nghiệp vụ kho

### Kết luận chính
**4 luồng đều có transaction atomic (DataSource.transaction + rollback), nhưng có 3 bug thực sự và 1 vấn đề thiết kế nghiêm trọng: hàng nhập kho được cộng ngay khi tạo phiếu ở trạng thái PENDING — từ chối phiếu không trừ kho.** Ngoài ra transfer có bug idempotency "hollow" (check nhưng không lưu).

### Tổng quan kiến trúc (mức độ tin cậy)

| Luồng | Module | Transaction | Rollback | Lock tồn kho | Mức audit |
|-------|--------|-------------|----------|--------------|-----------|
| Nhập kho | `inventory-receipt` | ✅ atomic | ✅ | ❌ không lock | Sâu |
| Xuất kho | `inventory-issues` | ✅ atomic | ✅ | ✅ `pessimistic_write` | Sâu (Phase 1) |
| Chuyển kho | `inventory-transfer` | ✅ atomic | ✅ | ❌ không lock | Sâu |
| Nhật ký kho | `inventory-transactions` (+history, snapshot) | ✅ log theo manager | — | — | Trung bình |

### 🐞 Phát hiện bug (theo mức độ)

**1. 🔴 CAO — Nhập kho: tồn kho không đồng bộ với vòng đời phiếu** (`inventory-receipt.service.ts:43–58` vs `:110–122`)
- `create()` **cộng kho ngay** dù phiếu ở trạng thái `PENDING`.
- `approve()` chỉ đổi status, **không cộng thêm**; `reject()` chỉ đổi status, **không trừ kho**.
- Hệ quả: phiếu bị reject nhưng hàng vẫn nằm trong tồn kho — lệch số liệu vĩnh viễn. Đây là lỗi logic nghiệp vụ, không phải crash.

**2. 🟠 TRUNG BÌNH-CAO — Transfer: `idempotencyKey` check nhưng không lưu** (`inventory-transfer.service.ts:22–37` vs entity `:6`)
- `checkDuplicate()` tìm theo `idempotencyKey`, nhưng `create()` ở dòng 25–26 **không truyền `idempotencyKey` vào entity**.
- Kết quả: cột unique `inventory_transfer_idempotency_key` luôn NULL → **retry tạo phiếu chuyển kho trùng vĩnh viễn**. Cơ chế idempotency hoàn toàn vô hiệu.

**3. 🟠 TRUNG BÌNH — Transfer: mã phiếu chứa ký tự `/`** (`inventory-transfer.service.ts:82`)
- `PX-${dd/MM/yyyy}` → mã như `PX-13/11/2026`. Chứa `/` trong mã định danh là anti-pattern (URL, export, in ấn đều rủi ro). Mã phiếu nên dạng `PX{YYYYMMDD}-XXXX` như xuất kho (`XK{YYYYMMDD}`).

**4. 🟡 THẤP-TRUNG BÌNH — Thiếu null-check khi tìm phiếu** 
- `inventory-receipt.service.ts:75` (`getById` → `update()`): `receipt.status` truy cập trên kết quả `findOne` có thể `null` → crash 500 thay vì 404.
- `inventory-transfer.service.ts:117` (`receive()`): cùng lỗi với `transfer.status`.

**5. 🟡 THẤP — Race condition tồn kho (nhập/chuyển kho)**
- Chỉ xuất kho dùng `pessimistic_write` lock. Nhập kho (`:84`) và chuyển kho (`:66`) đọc `before` → tính → `update` không lock. Hai request đồng thời có thể ghi đè lẫn nhau (lost update). Xuất kho thì an toàn — mức độ không đồng nhất giữa các luồng.

**6. 🟡 THẤP — Transfer không validate `from ≠ to`** (`inventory-transfer.service.ts:20`)
- Chuyển kho trong cùng kho được phép: trừ rồi cộng lại y hệt, sinh 2 bản ghi nhật ký thừa, net = 0.

**7. ℹ️ Quan sát — `stock-calculator.ts` tính "tồn kho" theo công thức khác service**
- `calculateIssueStockAfter = before − quantity` (không trừ reserved), trong khi service tính `after = beforeOnHand − reserved − quantity`. Hai định nghĩa "tồn kho" khác nhau trong cùng module — dễ gây nhầm lẫn khi mở rộng (không phải bug crash).

### 💡 Đề xuất (ưu tiên)

- **#1 là phải sửa trước**: quyết định nghiệp vụ — hoặc chỉ cộng kho khi `approve()`, hoặc `reject()` phải rollback tồn kho. Hiện tại là "hủy phiếu nhưng hàng không trả lại".
- **#2 sửa 1 dòng**: thêm `idempotencyKey: dto.idempotencyKey` vào `create()` của transfer. Chi phí cực thấp, giá trị cao.
- **#3**: đổi format mã phiếu transfer sang `PX{YYYYMMDD}-XXXX` (đồng bộ với `XK`/mã phiếu nhập).
- **#4**: thêm `if (!receipt) throw NotFoundException` — 2 chỗ.
- **#5**: cân nhắc áp dụng pessimistic lock cho nhập/chuyển kho để đồng bộ với xuất kho.

### Ghi chú phạm vi
- Audit sâu cho: `inventory-receipt`, `inventory-issues`, `inventory-transfer`, `inventory-transactions` (core).
- `inventory-transaction-history`, `inventory-daily-snapshot`, `inventory-batch` đọc cấu trúc + đã có spec cover (DailySnapshot có test riêng), **chưa audit logic chi tiết** — nếu cần, tôi audit bổ sung 3 module này ở lượt sau.

Không có file nào bị sửa trong lượt này (chỉ đọc + phân tích). Bạn muốn tôi sửa bug #1 và #2 trước không?
