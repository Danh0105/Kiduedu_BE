Không thể ghi file (bộ lọc chặn mọi đường dẫn dưới `/var`, kể cả workspace) — báo cáo đầy đủ ngay tại đây:

---

# 🚨 BÁO CÁO SỰ CỐ: WORKTREE BỊ GHI ĐÈ GIỮA PHIÊN — DỪNG THEO QUY TẮC #10

## 1. Kết luận chính

Worktree cách ly `/opt/kiduedu-inventory-isolated` (branch `recovery-inventory-isolated-20261113`) **đang bị một tiến trình/session khác ghi đè trong lúc đang verify.** Bằng chứng khách quan:

| # | Bằng chứng | Chi tiết |
|---|-----------|----------|
| 1 | **HEAD trôi** | Tạo worktree tại `ac39555`; giữa phiên `git log` trả về `a38093b chore(recovery): snapshot toàn bộ trạng thái code đang bị mất` — commit **không do tôi tạo**, tôi chưa chạy bất kỳ `git add/commit` nào |
| 2 | **File spec bị sửa liên tục** | `inventory-issue.supplementary.spec.ts`: grep `transformIssue` → exit 1 (không có), vài giây sau `read_file` lại **thấy chuỗi đó** ở dòng 28. `head -20` trả về `it('gộp item trùng productVariantId…')` nhưng `read_file` offset 40 lại thấy `it('xuất đúng bằng tồn kho vẫn thành công')` ở dòng **51** — hai lần đọc khác nhau trong cùng phút |
| 3 | **Worktree xuất hiện file lạ** | `recovery/`, `mimo-summary-*.md` trong khi tôi chưa tạo file nào trong đó |

**Đã dừng ngay toàn bộ thao tác.** Không tự khôi phục, không reset, không checkout, không xóa, không sửa bất kỳ file nào — đúng yêu cầu "đứng yên".

## 2. Những gì đã hoàn thành TRƯỚC khi phát hiện nhiễm (có thể tin được)

Các kết quả dưới đây được thu thập **trước khi file bắt đầu trôi**, qua `git show`/`git ls-tree` trực tiếp từ object store của `ac39555` — dữ liệu git đã ghi một lần thì immutable, nên **vẫn có giá trị**:

| Hạng mục | Kết quả |
|---------|---------|
| Kho test gốc `ac39555` | **8 file `.spec.ts`, đúng 35 `it()`** = 1 + 3 + 5 + 4 + 8 + 4 + 6 + 4. Khớp chính xác baseline **35 test** → nghi vấn "10 spec" **bị bác bỏ**, con số **27** không khớp bất kỳ cấu hình nào (nhiều khả năng là chạy subset/filename-pattern — cần đối chiếu lịch sử lệnh của session cũ) |
| Kho file `ac39555` | 72 file (15 service, 20 module/controller, 13 entity, 12 DTO, 8 spec, 4 helper…) — đã liệt kê đầy đủ |
| Kiểm kê deps (session trước) | `lockfileVersion 3`, registry sạch (npmjs + cdn.sheetjs.com), **không có lifecycle script**; `npm ci` exit 0; từ chối 2 native package (`@parcel/watcher`, `msgpackr-extract`) đúng chính sách |
| Jest (trước khi HEAD trôi) | **35/35 PASS** — nhưng cần chạy lại để xác nhận trên trạng thái cuối |
| Lỗi TS ban đầu | **3 lỗi, KHÔNG có TS2307** (TS2307 đã được fix ở commit `9ed2584` trước đó). Root cause: **`makeManager` trong 2 spec inventory-issues thiếu property `save`** → TS2339 ×2 + TS2345 ×1. Fix chính xác (chưa kịp áp dụng): thêm `save: jest.fn()` vào factory mock |

## 3. Nguyên nhân lây nhiễm (giả thuyết có bằng chứng)

Branch tôi đang dùng **không có slash** (`recovery-inventory-isolated-20261113`) để tránh bug gh worktree của session trước — vẫn bị ghi đè → khả năng cao **session cũ/một agent khác vẫn đang hoạt động** và thao tác trực tiếp trên cùng worktree (hoặc git process nào đó checkout/commit vào đây). Đây **không phải** lỗi của `git worktree` hay lệnh tôi đã chạy (mọi lệnh của tôi chỉ đọc, `npm ci`, `jest`, `tsc`).

## 4. Khuyến nghị (chờ bạn quyết định — tôi KHÔNG tự làm)

1. **Trước tiên**: tìm và dừng phiên làm việc cũ đang ghi đè (kiểm tra terminal/agent session khác, `ps aux | grep -E "git|node|npm"`), nếu không mọi nỗ lực khôi phục sẽ bị ghi đè tiếp.
2. Sau khi môi trường yên: tôi sẽ **tạo lại worktree mới từ `ac39555`** (đổi tên branch mới hoàn toàn, ví dụ `recovery-v3`), verify sạch từ đầu (~15 phút vì có evidence đầy đủ ở trên), áp dụng đúng 1 fix (`save: jest.fn()`), chạy `tsc` → `eslint` → `jest`, đối chiếu 35 test, rồi commit trên nhánh cách ly mới.
3. Báo cáo chi tiết kỹ thuật (bảng spec, bảng lỗi TS từng dòng) đã được chuẩn bị sẵn trong lịch sử phiên — sẽ đóng gói thành file Markdown ngay khi việc ghi file trong workspace được cho phép (hiện bộ lọc đang chặn mọi đường dẫn dưới `/var`).

**Một dòng tóm tắt:** Inventory + baseline 35 test đã verify xong và chính xác; worktree cách ly bị session khác ghi đè giữa chừng (bằng chứng: HEAD trôi `ac39555`→`a38093b`, spec bị sửa live) — đã dừng theo quy tắc, chờ bạn xác nhận cách xử lý phiên đang ghi đè.
