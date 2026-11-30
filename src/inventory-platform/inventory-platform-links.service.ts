import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryPlatformClient } from './platform-client';
import { PlatformError } from './platform-errors';

export const variantExternalId = (variantId: number) => `variant:${variantId}`;
export const platformWarehouseCode = (warehouseId: number) => `KD-WH-${warehouseId}`;
export const platformItemSku = (variantId: number) => `KD-V-${variantId}`;

type Db = DataSource | EntityManager;

/**
 * Mapping between local numeric ids and Inventory Platform UUIDs (table inventory_platform_links).
 * Platform objects are created lazily with deterministic Idempotency-Keys, so concurrent callers converge.
 */
@Injectable()
export class InventoryPlatformLinksService {
  private readonly cache = new Map<string, string>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly client: InventoryPlatformClient,
  ) {}

  // ---------------- warehouses ----------------
  async ensureWarehouse(warehouseId: number): Promise<string> {
    const existing = await this.findPlatformId('warehouse', warehouseId);
    if (existing) return existing;
    const [wh] = await this.dataSource.query(
      'SELECT warehouse_id, warehouse_code, warehouse_name FROM warehouses WHERE warehouse_id = $1',
      [warehouseId],
    );
    if (!wh) throw new NotFoundException(`Kho ${warehouseId} không tồn tại`);
    const code = platformWarehouseCode(warehouseId);
    let platformId: string;
    try {
      const created = await this.client.post<{ id: string }>(
        '/v1/warehouses',
        {
          code,
          name: String(wh.warehouse_name || wh.warehouse_code || code).slice(0, 255),
          warehouseType: 'STORE',
          metadata: { localWarehouseId: warehouseId, localCode: wh.warehouse_code },
        },
        { idempotencyKey: `kido-warehouse-${warehouseId}-create` },
      );
      platformId = created.id;
    } catch (e) {
      // Code already used on the platform (e.g. created before the link row was written): reuse it.
      if (!(e instanceof PlatformError) || e.platformStatus !== 409) throw e;
      const all = await this.client.list<{ id: string; code: string }>('/v1/warehouses');
      const found = all.find((w) => w.code === code);
      if (!found) throw e;
      platformId = found.id;
    }
    return this.saveLink('warehouse', warehouseId, platformId);
  }

  async warehouseLocalId(platformWarehouseId: string): Promise<number | null> {
    return this.findLocalId('warehouse', platformWarehouseId);
  }

  // ---------------- variants / items ----------------
  async ensureVariant(variantId: number): Promise<string> {
    const existing = await this.findPlatformId('variant', variantId);
    if (existing) return existing;
    const [v] = await this.dataSource.query(
      `SELECT pv.variant_id, pv.variant_name, pv.sku, p.product_name
         FROM product_variants pv LEFT JOIN products p ON p.product_id = pv.product_id
        WHERE pv.variant_id = $1`,
      [variantId],
    );
    if (!v) throw new BadRequestException(`Biến thể ${variantId} không tồn tại`);
    const externalProductId = variantExternalId(variantId);
    const found = await this.client.get<{ data: { id: string }[] }>('/v1/items', {
      externalProductId,
    });
    let itemId = found.data?.[0]?.id;
    if (!itemId) {
      const name =
        [v.product_name, v.variant_name].filter(Boolean).join(' - ') || platformItemSku(variantId);
      const created = await this.client.post<{ id: string }>(
        '/v1/items',
        {
          sku: platformItemSku(variantId),
          name: name.slice(0, 255),
          baseUnit: 'pcs',
          trackingType: 'BATCH',
          allocationStrategy: 'FIFO',
          externalProductId,
          metadata: { localVariantId: variantId, localSku: v.sku ?? null },
        },
        { idempotencyKey: `kido-item-variant-${variantId}-create` },
      );
      itemId = created.id;
    }
    return this.saveLink('variant', variantId, itemId);
  }

  async variantLocalId(platformItemId: string): Promise<number | null> {
    return this.findLocalId('variant', platformItemId);
  }

  // ---------------- batches (cost) and slots (batch@warehouse exposed to FE as numeric batch_id) ----------------
  async saveBatch(
    db: Db,
    platformBatchId: string,
    unitCost: number | null,
    meta: Record<string, unknown> = {},
  ) {
    await db.query(
      `INSERT INTO inventory_platform_links (kind, local_id, platform_id, unit_cost, meta)
       VALUES ('batch', 0, $1, $2, $3::jsonb) ON CONFLICT DO NOTHING`,
      [platformBatchId, unitCost, JSON.stringify(meta)],
    );
  }

  async batchCosts(platformBatchIds: string[]): Promise<Map<string, number | null>> {
    const ids = [...new Set(platformBatchIds.filter(Boolean))];
    const out = new Map<string, number | null>();
    if (!ids.length) return out;
    const rows = await this.dataSource.query(
      `SELECT platform_id, unit_cost FROM inventory_platform_links WHERE kind = 'batch' AND platform_id = ANY($1)`,
      [ids],
    );
    for (const r of rows) out.set(r.platform_id, r.unit_cost == null ? null : Number(r.unit_cost));
    return out;
  }

  async slotId(platformBatchId: string, platformWarehouseId: string): Promise<number> {
    const key = `${platformBatchId}:${platformWarehouseId}`;
    await this.dataSource.query(
      `INSERT INTO inventory_platform_links (kind, local_id, platform_id) VALUES ('slot', 0, $1) ON CONFLICT DO NOTHING`,
      [key],
    );
    const [row] = await this.dataSource.query(
      `SELECT id FROM inventory_platform_links WHERE kind = 'slot' AND platform_id = $1`,
      [key],
    );
    return Number(row.id);
  }

  async slot(slotId: number): Promise<{ batchId: string; warehouseId: string } | null> {
    const [row] = await this.dataSource.query(
      `SELECT platform_id FROM inventory_platform_links WHERE kind = 'slot' AND id = $1`,
      [slotId],
    );
    if (!row) return null;
    const [batchId, warehouseId] = String(row.platform_id).split(':');
    return { batchId, warehouseId };
  }

  // ---------------- internals ----------------
  private async findPlatformId(
    kind: 'warehouse' | 'variant',
    localId: number,
  ): Promise<string | null> {
    const ck = `${kind}:l:${localId}`;
    const hit = this.cache.get(ck);
    if (hit) return hit;
    const [row] = await this.dataSource.query(
      'SELECT platform_id FROM inventory_platform_links WHERE kind = $1 AND local_id = $2',
      [kind, localId],
    );
    if (!row) return null;
    this.remember(kind, localId, row.platform_id);
    return row.platform_id;
  }

  private async findLocalId(
    kind: 'warehouse' | 'variant',
    platformId: string,
  ): Promise<number | null> {
    const ck = `${kind}:p:${platformId}`;
    const hit = this.cache.get(ck);
    if (hit) return Number(hit);
    const [row] = await this.dataSource.query(
      'SELECT local_id FROM inventory_platform_links WHERE kind = $1 AND platform_id = $2',
      [kind, platformId],
    );
    if (!row) return null;
    this.remember(kind, Number(row.local_id), platformId);
    return Number(row.local_id);
  }

  private async saveLink(
    kind: 'warehouse' | 'variant',
    localId: number,
    platformId: string,
  ): Promise<string> {
    await this.dataSource.query(
      'INSERT INTO inventory_platform_links (kind, local_id, platform_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [kind, localId, platformId],
    );
    const [row] = await this.dataSource.query(
      'SELECT platform_id FROM inventory_platform_links WHERE kind = $1 AND local_id = $2',
      [kind, localId],
    );
    if (row.platform_id !== platformId) {
      throw new Error(
        `Inventory link conflict for ${kind} ${localId}: ${row.platform_id} vs ${platformId}`,
      );
    }
    this.remember(kind, localId, platformId);
    return platformId;
  }

  private remember(kind: string, localId: number, platformId: string) {
    this.cache.set(`${kind}:l:${localId}`, platformId);
    this.cache.set(`${kind}:p:${platformId}`, String(localId));
  }
}
