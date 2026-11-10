# MODULE INVENTORY — KiduBE (NestJS + PostgreSQL/TypeORM)
> Audit ngày 2026-11-09. Nguồn: 56 file `*.module.ts`, 67 controller, 70 service trong `src/`.
> Phân loại: **CORE** = lõi domain, **SUPPORT** = hạ tầng/tích hợp, **FRAG** = module rời rạc/cần gộp.

## 1. Phân nhóm theo bounded context

### Identity & Access (FRAG — tách rời users/auth/admin)
| Module | File | Controller | Service | Ghi chú |
|---|---|---|---|---|
| UsersModule | src/users/users.module.ts | users.controller | users.service | Có users.admin controller riêng |
| AuthModule | src/auth/auth.module.ts | auth.controller | auth.service | Chỉ depend UsersModule |
| AdminActivityModule | src/admin/admin-activity.module.ts | admin-activity + admin-logs | admin-activity + admin-logs | 2 controller/2 service 1 module |

### Catalog (FRAG — 5 module nhỏ cùng domain "hàng hóa")
| Module | File | Ghi chú |
|---|---|---|
| CategoryModule | src/categories/ | brand/category tách riêng dù cùng aggregate |
| BrandModule | src/brands/ | |
| ProductsModule | src/products/ | God-service: products.service + product-variant.service + product-variant-option + product-variant-option-value + product-image (3.811 dòng) |
| AttributeModule | src/attributes/ | |
| ReviewModule | src/reviews/ | |

### Inventory & Warehouse (FRAG — 4 module receipt/transfer/stock/transactions)
| Module | File | Ghi chú |
|---|---|---|
| InventoryModule | src/inventory/ | ProductVariantInventory entity bị 4 module khác import |
| InventoryBatchModule | src/inventory-batch/ | |
| InventoryReceiptModule | src/inventory-receipt/ | |
| InventoryTransferModule | src/inventory-transfer/ | |
| StockModule | src/stock/ | + stock-alerts controller |
| WarehouseModule | src/warehouse/ | |

### Order & Promotion (CORE)
| Module | File | Ghi chú |
|---|---|---|
| OrderModule | src/order/ | order.controller (5.087 dòng, ~60 endpoint) |
| VoucherModule | src/voucher/ | |
| BannerModule | src/banners/ | Thuộc marketing nhưng để riêng |
| CartModule | src/cart/ | |

### Payment & Banking (SUPPORT — tích hợp ngoài)
| Module | File | Ghi chú |
|---|---|---|
| MomoModule | src/momo/ | |
| VnpayModule | src/vnpay/ | |
| BankTransferModule | src/bank-transfer/ | |
| VietTinBank (vietqr/inq-bill/notify-bill) | src/viettinbank/ | 3 module, 3 controller, prefix rời rạc (`/vpg/collection/api/v1`, `/api/v1`) |

### Customer & Engagement (FRAG)
| Module | File |
|---|---|
| AddressModule | src/address/ |
| NotificationModule | src/notification/ |
| TrackingModule | src/tracking/ |
| ChatModule (conversations/messages/chat-realtime/chat) | src/conversations/, src/messages/, src/chat-realtime/, src/chat/ — 4 module cho 1 use-case chat |

### Delivery (CORE)
| Module | File | Ghi chú |
|---|---|---|
| DeliveryModule | src/delivery/ | order-package + delivery-fee (4.868 + 2.582 dòng) |

### Reporting (CORE)
| Module | File | Ghi chú |
|---|---|---|
| StatsModule | src/stats/ | stats + product-performance + business + dashboard (4 controller, 4 service) |

### Platform/Infra (SUPPORT)
| Module | File | Ghi chú |
|---|---|---|
| AppModule | src/app.module.ts | CacheModule Redis + ConfigModule Joi |
| DatabaseModule | src/database/ | entities.ts tập trung |
| CommonModule | src/common/ | filters/guards/interceptors/decorators/utils |
| JobsModule (bullmq + queue + queues) | src/bullmq/, src/queue/, src/queues/ | 3 module cho job processing |
| UploadModule | src/upload/ | MinIO |
| MediaModule | src/media/ | |
| SeederModule | src/seeder/ | |
| HealthModule | src/health/ | |
| ScriptsModule | src/scripts/ | |

## 2. Thống kê
- **56 module** / **67 controller** / **70 service** / **135 DTO** / **32 entity**
- Module lớn nhất: ProductsModule (5 service), StatsModule (4 controller)
- Lộn xộn nhất: chat (4 module), jobs (3 module), inventory (4 module + 1 entity dùng chung)

## 3. Đánh giá FRAG/CORE
- **God service**: products.service (3.811 dòng), order.service (4.130), order.controller (5.087), delivery-fee (2.582)
- **Logic sai tầng**: controller chứa business logic (order, delivery-fee, order-package)
- **Thiếu repository layer**: service inject thẳng Repository<T>, query SQL trong service
