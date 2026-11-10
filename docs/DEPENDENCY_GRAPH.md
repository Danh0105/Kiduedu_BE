# Dependency Graph — Sơ đồ phụ thuộc module

> **Ngày:** 2026-11-09 · **Nguồn dữ liệu:** `src/**/*.module.ts` + cross-import scan (Python AST-lite)
> **Mục đích:** xác định đúng coupling, hub và phụ thuộc giữa các module trước khi refactor.

## 1. Phụ thuộc chính (top)

```
auth ─────────────► users
orders ───────────► order/delivery, users, promotions
statistics ───────► orders, products, variants, inventory, inventory-batch
inventory-issues ─► inventory, transactions, daily-snapshot, warehouse
momo ─────────────► orders
viettinbank ──────► orders
settings ─────────► email-queue (BullMQ)
prizes ───────────► participants
admin ────────────► activity-log
product-variant ──► product-variant-price, inventory (per import graph)
```

## 2. Hub / điểm tập trung

- **`ProductVariant`** — entity dùng chung ở 4 nhóm: variant, pricing, inventory, order.
- **`ProductVariantInventory`** — bị inventory-receipt, transfer, transactions, stock, issues import.
- **`Order`** — bị statistics, momo, users, promotions import (hub 1 chiều).

## 3. Coupling hai chiều & hub (đã kiểm chứng bằng import graph)

| Cặp / Hub | Dữ liệu kiểm chứng | Mức |
|---|---|---|
| **inventory (hub)** | 7 export `ProductVariantInventory` -> inventory-receipt/transfer/...; 4 import ngược lại | **2 chiều thật** — tách interface |
| **auth → users** | auth import users: 2; users import auth: 0 | 1 chiều (ổn) |
| **order (hub)** | order → auth(1), admin(1); bị statistics(4), momo(2), users(1), promotions(1) import | 1 chiều (ổn) |
| **variants/pricing/stock/inventory** | 4 module cùng đụng entity `ProductVariant` | dùng entity chung, tách dần |

> Kiểm chứng: cặp order ↔ delivery **không** có import 2 chiều (0/0) — coupling giữa chúng đi qua hợp đồng API/DB, không qua code.

## 4. Phụ thuộc hạ tầng

| Module | Hạ tầng |
|---|---|
| `email.queue` | **BullMQ / Redis** |
| `app` | **CacheModule (KeyvRedis)** |
| `auth` | **JWT (JwtModule)** |
| `momo / vnpay / viettinbank` | **HTTP client bên ngoài** |
| `gpt / chatbot` | **OpenAI / Google / TTS** |
| `tts` | **fpt.ai** |
| `upload` | **multer disk** |
| `database` | PostgreSQL / TypeORM (global) |

## 5. Khuyến nghị cấu trúc

1. **Tách `inventory` thành module lõi + interface** — receipt/transfer/transactions chỉ phụ thuộc interface `InventoryPort`.
2. **Đưa `order/delivery` thành module phẳng `deliveries/`** — khớp pattern phần còn lại của codebase.
3. **Giữ hub `ProductVariant` nhưng giới hạn bề mặt export** — chỉ export service/interface, không export entity trực tiếp.
4. **Thêm Domain Events cho luồng checkout -> stock -> delivery** để giảm coupling trực tiếp giữa order và inventory.
