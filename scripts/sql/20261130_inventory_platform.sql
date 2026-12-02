-- Inventory Platform integration (feature inventory-platform-integration, 2026-11-30)
-- Idempotent, additive only. Apply with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/20261130_inventory_platform.sql
-- 2026-12-02: cập nhật theo schema mới (product_detail_id, cột audit của AuditEntity) trước lần áp dụng đầu tiên.
-- Do NOT use "npm run migration:run" for this (the repo's only TypeORM migration is a historical full-schema init).
BEGIN;

-- Mapping local numeric ids <-> Inventory Platform UUIDs.
-- kind: 'warehouse' (local_id = warehouses.warehouse_id), 'variant' (local_id = product_details.product_detail_id),
--       'batch' (local_id = 0, platform_id = batch uuid, unit_cost), 'slot' (platform_id = '<batchUuid>:<warehouseUuid>' -> numeric id exposed to FE as batch_id)
CREATE TABLE IF NOT EXISTS inventory_platform_links (
  id           bigserial PRIMARY KEY,
  kind         varchar(16)  NOT NULL,
  local_id     bigint       NOT NULL DEFAULT 0,
  platform_id  varchar(128) NOT NULL,
  unit_cost    numeric(18,2),
  meta         jsonb        NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz  NOT NULL DEFAULT now(),
  updated_at   timestamptz  NOT NULL DEFAULT now(),
  created_by   int,
  updated_by   int,
  CONSTRAINT uq_inventory_platform_links_platform UNIQUE (kind, platform_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_platform_links_local
  ON inventory_platform_links (kind, local_id) WHERE kind IN ('warehouse', 'variant');

-- Durable journal of every write sent to the platform (committed BEFORE the HTTP call, finished by roll-forward).
CREATE TABLE IF NOT EXISTS inventory_platform_ops (
  id                    bigserial PRIMARY KEY,
  op_key                varchar(255) NOT NULL UNIQUE,
  kind                  varchar(32)  NOT NULL,
  local_ref             varchar(64)  NOT NULL,
  method                varchar(8)   NOT NULL,
  path                  varchar(255) NOT NULL,
  payload               jsonb        NOT NULL,
  payload_hash          varchar(64)  NOT NULL,
  context               jsonb        NOT NULL DEFAULT '{}'::jsonb,
  status                varchar(20)  NOT NULL DEFAULT 'PENDING', -- PENDING | POSTED | REJECTED | NEEDS_ATTENTION
  attempts              int          NOT NULL DEFAULT 0,
  last_error            text,
  lease_until           timestamptz,
  platform_document_id  varchar(64),
  result                jsonb,
  created_at            timestamptz  NOT NULL DEFAULT now(),
  updated_at            timestamptz  NOT NULL DEFAULT now(),
  created_by            int,
  updated_by            int
);
CREATE INDEX IF NOT EXISTS ix_inventory_platform_ops_pending
  ON inventory_platform_ops (status, lease_until) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS ix_inventory_platform_ops_ref ON inventory_platform_ops (kind, local_ref);

-- Batch/warehouse chosen for an order at confirmation (stock is deducted when the order moves to Shipping).
-- legacy_deducted = true: order was confirmed before cutover, legacy already deducted stock.
CREATE TABLE IF NOT EXISTS inventory_platform_order_allocations (
  id                     bigserial PRIMARY KEY,
  order_id               int          NOT NULL,
  product_detail_id      int          NOT NULL,
  quantity               int          NOT NULL CHECK (quantity > 0),
  warehouse_id           int          NOT NULL,
  platform_batch_id      varchar(64),
  unit_cost              numeric(18,2),
  legacy_deducted        boolean      NOT NULL DEFAULT false,
  created_at             timestamptz  NOT NULL DEFAULT now(),
  updated_at             timestamptz  NOT NULL DEFAULT now(),
  created_by             int,
  updated_by             int
);
CREATE INDEX IF NOT EXISTS ix_inventory_platform_order_allocations_order
  ON inventory_platform_order_allocations (order_id);

COMMIT;
