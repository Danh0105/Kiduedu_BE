import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InventoryPlatformClient } from './platform-client';
import {
  InventoryPlatformLinksService,
  variantExternalId,
} from './inventory-platform-links.service';
import { toInt } from './inventory-platform.mappers';

export interface StockKey {
  variantId: number;
  warehouseId: number;
}

/**
 * product_detail_inventory becomes a read-model when INVENTORY_PROVIDER=platform (DESIGN v2 D9):
 * stock_quantity = platform totals.onHand for (warehouse, item), refreshed after each posted op and periodically.
 */
@Injectable()
export class InventoryPlatformReadModelService {
  private readonly logger = new Logger(InventoryPlatformReadModelService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly client: InventoryPlatformClient,
    private readonly links: InventoryPlatformLinksService,
  ) {}

  async refresh(keys: StockKey[]) {
    const unique = [
      ...new Map(keys.map((k) => [`${k.variantId}:${k.warehouseId}`, k])).values(),
    ].sort((a, b) => a.warehouseId - b.warehouseId || a.variantId - b.variantId);
    for (const k of unique) {
      const platformWarehouseId = await this.links.ensureWarehouse(k.warehouseId);
      await this.dataSource.transaction(async (m) => {
        // Same lock as the legacy write path, so refreshes of one key never interleave.
        await m.query('SELECT pg_advisory_xact_lock($1, $2)', [k.warehouseId, k.variantId]);
        const res = await this.client.get<{ totals?: { onHand?: string } }>('/v1/stock/balances', {
          warehouseId: platformWarehouseId,
          externalProductId: variantExternalId(k.variantId),
          limit: 1,
        });
        await this.upsert(m, k, toInt(res.totals?.onHand));
      });
    }
  }

  /** Full rebuild from platform balances; keys not present on the platform are set to 0. Returns changed rows. */
  async refreshAll(): Promise<{ checked: number; changed: number }> {
    const balances = await this.client.list<{
      warehouseId: string;
      itemId: string;
      onHand: string;
    }>('/v1/stock/balances', { includeZero: 'true' }, 200_000);
    const totals = new Map<string, number>();
    for (const b of balances) {
      const wh = await this.links.warehouseLocalId(b.warehouseId);
      const variant = await this.links.variantLocalId(b.itemId);
      if (wh == null || variant == null) continue;
      const key = `${variant}:${wh}`;
      totals.set(key, (totals.get(key) ?? 0) + toInt(b.onHand));
    }
    const linkedWarehouses: { local_id: string }[] = await this.dataSource.query(
      `SELECT local_id FROM inventory_platform_links WHERE kind = 'warehouse'`,
    );
    const whIds = linkedWarehouses.map((r) => Number(r.local_id));
    const local: { variant_id: number; warehouse_id: number; stock_quantity: number }[] =
      whIds.length
        ? await this.dataSource.query(
            'SELECT product_detail_id AS variant_id, warehouse_id, stock_quantity FROM product_detail_inventory WHERE warehouse_id = ANY($1)',
            [whIds],
          )
        : [];
    for (const r of local) {
      const key = `${r.variant_id}:${r.warehouse_id}`;
      if (!totals.has(key)) totals.set(key, 0);
    }
    const current = new Map(
      local.map((r) => [`${r.variant_id}:${r.warehouse_id}`, Number(r.stock_quantity)]),
    );
    let changed = 0;
    for (const [key, value] of totals) {
      if (current.get(key) === value) continue;
      const [variantId, warehouseId] = key.split(':').map(Number);
      await this.dataSource.transaction(async (m) => {
        await m.query('SELECT pg_advisory_xact_lock($1, $2)', [warehouseId, variantId]);
        await this.upsert(m, { variantId, warehouseId }, value);
      });
      changed++;
    }
    if (changed) this.logger.log(`Read-model reconciliation updated ${changed} stock rows`);
    return { checked: totals.size, changed };
  }

  private async upsert(m: { query: DataSource['query'] }, k: StockKey, stock: number) {
    await m.query(
      `INSERT INTO product_detail_inventory (product_detail_id, warehouse_id, stock_quantity, safety_stock, updated_at)
       VALUES ($1, $2, $3, 0, now())
       ON CONFLICT (product_detail_id, warehouse_id) DO UPDATE SET stock_quantity = EXCLUDED.stock_quantity, updated_at = now()`,
      [k.variantId, k.warehouseId, stock],
    );
  }
}
