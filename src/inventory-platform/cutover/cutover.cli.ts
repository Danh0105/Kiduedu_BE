/**
 * Cutover tool: move current stock from Kiduedu_BE (product_detail_inventory / inventory_batches) to the
 * Inventory Platform as OPENING documents (GĐ2, all warehouses at once — DECISIONS-2026-11-30 Q5).
 *
 *   node dist/inventory-platform/cutover/cutover.cli.js report                       # read-only
 *   node dist/inventory-platform/cutover/cutover.cli.js execute --confirm-cutover    # writes to the platform
 *   node dist/inventory-platform/cutover/cutover.cli.js verify                       # read-only comparison
 *
 * Run "execute" while INVENTORY_PROVIDER=legacy and with stock writes frozen (no receipts/issues/transfers/
 * order confirmations). Every platform write uses a deterministic Idempotency-Key, so re-running is safe.
 * Afterwards: verify -> set INVENTORY_PROVIDER=platform -> restart.
 */
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import {
  InventoryPlatformLinksService,
  variantExternalId,
} from '../inventory-platform-links.service';
import { InventoryPlatformClient } from '../platform-client';
import { money, PlatformMovement, qty, toInt } from '../inventory-platform.mappers';
import { LegacyBatch, planOpening, StockRow } from './cutover.plan';

const log = new Logger('InventoryCutover');
const CHUNK = 400;

async function main() {
  const [cmd = 'report', ...flags] = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const ds = app.get(DataSource);
    const links = app.get(InventoryPlatformLinksService);
    const client = app.get(InventoryPlatformClient);

    const stock: StockRow[] = await ds.query(
      'SELECT product_detail_id AS variant_id, warehouse_id, stock_quantity FROM product_detail_inventory ORDER BY warehouse_id, product_detail_id',
    );
    const batches: LegacyBatch[] = await ds.query(`
      SELECT b.batch_id, b.product_detail_id AS variant_id, b.unit_cost, b.remaining_quantity, r.warehouse_id
        FROM inventory_batches b
        LEFT JOIN inventory_receipt_items i ON i.item_id = b.receipt_item_id
        LEFT JOIN inventory_receipts r ON r.receipt_id = i.receipt_id
       WHERE b.remaining_quantity > 0`);
    const lastCostRows: { variant_id: number; unit_cost: string }[] = await ds.query(`
      SELECT DISTINCT ON (i.product_detail_id) i.product_detail_id AS variant_id, i.unit_cost
        FROM inventory_receipt_items i JOIN inventory_receipts r ON r.receipt_id = i.receipt_id
       WHERE r.type = 'import' AND i.product_detail_id IS NOT NULL
       ORDER BY i.product_detail_id, i.created_at DESC`);
    const lastCost = new Map(lastCostRows.map((r) => [Number(r.variant_id), Number(r.unit_cost)]));
    const inTransit: { n: string }[] = await ds.query(
      `SELECT count(*) n FROM inventory_transfers WHERE status = 'IN_TRANSIT'`,
    );
    const confirmed: { order_id: number }[] = await ds.query(
      `SELECT id AS order_id FROM orders WHERE status = 'Confirmed' ORDER BY id`,
    );
    const warehouses: { warehouse_id: number }[] = await ds.query(
      'SELECT warehouse_id FROM warehouses ORDER BY warehouse_id',
    );
    const plan = planOpening(stock, batches, lastCost);

    const summary = {
      provider: process.env.INVENTORY_PROVIDER ?? 'legacy',
      warehouses: warehouses.length,
      stockRows: stock.filter((s) => s.stock_quantity > 0).length,
      totalUnits: stock.reduce((a, s) => a + Math.max(0, s.stock_quantity), 0),
      openingLines: [...plan.perWarehouse.values()].reduce((a, l) => a + l.length, 0),
      inTransitTransfers: Number(inTransit[0].n),
      confirmedOrders: confirmed.length,
      exceptions: plan.exceptions,
    };

    if (cmd === 'report') {
      log.log(JSON.stringify(summary, null, 2));
      return;
    }

    if (cmd === 'verify') {
      const balances = await client.list<{ warehouseId: string; itemId: string; onHand: string }>(
        '/v1/stock/balances',
        {},
        500_000,
      );
      const platform = new Map<string, number>();
      for (const b of balances) {
        const wh = await links.warehouseLocalId(b.warehouseId);
        const v = await links.variantLocalId(b.itemId);
        if (wh == null || v == null) continue;
        platform.set(`${v}:${wh}`, (platform.get(`${v}:${wh}`) ?? 0) + toInt(b.onHand));
      }
      const mismatches: string[] = [];
      const seen = new Set<string>();
      for (const s of stock) {
        const k = `${s.variant_id}:${s.warehouse_id}`;
        seen.add(k);
        const p = platform.get(k) ?? 0;
        if (p !== Math.max(0, s.stock_quantity))
          mismatches.push(
            `variant=${s.variant_id} wh=${s.warehouse_id} local=${s.stock_quantity} platform=${p}`,
          );
      }
      for (const [k, p] of platform)
        if (!seen.has(k) && p !== 0) mismatches.push(`${k} local=0 platform=${p}`);
      log.log(
        JSON.stringify(
          { checked: seen.size, mismatches: mismatches.length, sample: mismatches.slice(0, 50) },
          null,
          2,
        ),
      );
      if (mismatches.length) process.exitCode = 2;
      return;
    }

    if (cmd !== 'execute')
      throw new Error(`Unknown command ${cmd} (report | execute --confirm-cutover | verify)`);
    if (!flags.includes('--confirm-cutover')) throw new Error('execute requires --confirm-cutover');
    if (summary.provider !== 'legacy')
      throw new Error(
        'Run execute with INVENTORY_PROVIDER=legacy (switch to platform after verify)',
      );
    if (summary.inTransitTransfers > 0)
      throw new Error(
        `${summary.inTransitTransfers} transfers are IN_TRANSIT — receive them before cutover`,
      );
    log.log(
      `Cutover plan: ${JSON.stringify({ ...summary, exceptions: summary.exceptions.length })}`,
    );
    for (const e of plan.exceptions) log.warn(e);

    for (const w of warehouses) await links.ensureWarehouse(Number(w.warehouse_id));
    const legacyBatchToPlatform = new Map<number, string>();
    for (const [warehouseId, lines] of plan.perWarehouse) {
      if (!lines.length) continue;
      const platformWarehouseId = await links.ensureWarehouse(warehouseId);
      for (const v of new Set(lines.map((l) => l.variantId))) await links.ensureVariant(v);
      for (let c = 0; c * CHUNK < lines.length; c++) {
        const chunk = lines.slice(c * CHUNK, (c + 1) * CHUNK);
        const res = await client.post<{
          document: { documentNo: string };
          movements: PlatformMovement[];
        }>(
          '/v1/stock/imports',
          {
            type: 'OPENING',
            warehouseId: platformWarehouseId,
            reasonCode: 'CUTOVER',
            externalRef: { type: 'kido_cutover', id: `w${warehouseId}-c${c}` },
            note: 'Tồn đầu kỳ chuyển từ Kiduedu_BE',
            lines: chunk.map((l) => ({
              externalProductId: variantExternalId(l.variantId),
              quantity: qty(l.quantity),
              ...(money(l.unitCost) !== undefined ? { unitCost: money(l.unitCost) } : {}),
              batch: { batchNumber: l.batchNumber },
            })),
          },
          { idempotencyKey: `kido-cutover-opening-w${warehouseId}-c${c}`, attempts: 5 },
        );
        for (const mv of res.movements ?? []) {
          const line = chunk[(mv.lineNo ?? 0) - 1];
          if (!line || !mv.batchId) continue;
          await links.saveBatch(ds, mv.batchId, line.unitCost, {
            legacyBatchId: line.legacyBatchId,
            batchNumber: line.batchNumber,
          });
          if (line.legacyBatchId) legacyBatchToPlatform.set(line.legacyBatchId, mv.batchId);
        }
        log.log(
          `OPENING ${res.document.documentNo}: warehouse ${warehouseId} chunk ${c} (${chunk.length} lines)`,
        );
      }
    }

    // Orders confirmed under legacy already had stock deducted: remember it so Shipping does not deduct again
    // and Cancelled returns the stock (CUSTOMER_RETURN).
    let marked = 0;
    for (const { order_id } of confirmed) {
      const [has]: unknown[] = await ds.query(
        'SELECT 1 FROM inventory_platform_order_allocations WHERE order_id = $1 LIMIT 1',
        [order_id],
      );
      if (has) continue;
      const [receipt]: { warehouse_id: number | null }[] = await ds.query(
        `SELECT warehouse_id FROM inventory_receipts WHERE type = 'export' AND reference_no = $1 ORDER BY receipt_id DESC LIMIT 1`,
        [`ORDER-${order_id}`],
      );
      const items: {
        variant_id: number;
        quantity: number;
        batch_id: number | null;
        cost_price: string | null;
      }[] = await ds.query(
        `SELECT oi.product_detail_id AS variant_id, oi.quantity, oi.batch_id,
                (SELECT b.unit_cost FROM inventory_batches b WHERE b.batch_id = oi.batch_id) AS cost_price
           FROM order_items oi WHERE oi.order_id = $1`,
        [order_id],
      );
      if (!receipt?.warehouse_id || !items.length) {
        log.warn(
          `Confirmed order ${order_id}: no legacy export receipt found — not marked (Shipping will deduct on the platform)`,
        );
        continue;
      }
      for (const it of items) {
        if (!it.variant_id) continue;
        let platformBatchId = it.batch_id
          ? (legacyBatchToPlatform.get(Number(it.batch_id)) ?? null)
          : null;
        if (!platformBatchId && it.batch_id) {
          const [link]: { platform_id: string }[] = await ds.query(
            `SELECT platform_id FROM inventory_platform_links WHERE kind = 'batch' AND meta->>'legacyBatchId' = $1 LIMIT 1`,
            [String(it.batch_id)],
          );
          platformBatchId = link?.platform_id ?? null;
        }
        await ds.query(
          `INSERT INTO inventory_platform_order_allocations (order_id, product_detail_id, quantity, warehouse_id, platform_batch_id, unit_cost, legacy_deducted)
           VALUES ($1, $2, $3, $4, $5, $6, true)`,
          [
            order_id,
            it.variant_id,
            it.quantity,
            receipt.warehouse_id,
            platformBatchId,
            it.cost_price,
          ],
        );
      }
      marked++;
    }
    log.log(`Marked ${marked}/${confirmed.length} confirmed orders as legacy-deducted`);
    log.log('Done. Next: run "verify", then set INVENTORY_PROVIDER=platform and restart the BE.');
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    log.error((e as Error | undefined)?.stack ?? e);
    process.exit(1);
  });
}
