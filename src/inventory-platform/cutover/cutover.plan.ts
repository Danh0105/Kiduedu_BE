/** Pure planning for the cutover (kept apart from the CLI so it can be unit-tested without booting Nest). */
export interface StockRow {
  variant_id: number;
  warehouse_id: number;
  stock_quantity: number;
}
export interface LegacyBatch {
  batch_id: number;
  variant_id: number;
  unit_cost: string | null;
  remaining_quantity: number;
  warehouse_id: number | null;
}
export interface OpeningLine {
  variantId: number;
  quantity: number;
  batchNumber: string;
  unitCost: number | null;
  legacyBatchId: number | null;
}

export function planOpening(
  stock: StockRow[],
  batches: LegacyBatch[],
  lastCost: Map<number, number>,
) {
  const byKey = new Map<string, LegacyBatch[]>();
  for (const b of batches) {
    if (!b.warehouse_id || b.remaining_quantity <= 0) continue;
    const k = `${b.variant_id}:${b.warehouse_id}`;
    (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(b);
  }
  const perWarehouse = new Map<number, OpeningLine[]>();
  const exceptions: string[] = [];
  for (const s of stock) {
    if (s.stock_quantity <= 0) {
      if (s.stock_quantity < 0)
        exceptions.push(
          `negative stock variant=${s.variant_id} wh=${s.warehouse_id} qty=${s.stock_quantity} (skipped)`,
        );
      continue;
    }
    let left = s.stock_quantity;
    const lines =
      perWarehouse.get(s.warehouse_id) ?? perWarehouse.set(s.warehouse_id, []).get(s.warehouse_id)!;
    const lots = (byKey.get(`${s.variant_id}:${s.warehouse_id}`) ?? []).sort(
      (a, b) => a.batch_id - b.batch_id,
    );
    for (const lot of lots) {
      if (left <= 0) break;
      const take = Math.min(left, lot.remaining_quantity);
      lines.push({
        variantId: s.variant_id,
        quantity: take,
        batchNumber: `LB-${lot.batch_id}`,
        unitCost: lot.unit_cost == null ? null : Number(lot.unit_cost),
        legacyBatchId: lot.batch_id,
      });
      left -= take;
    }
    const lotTotal = lots.reduce((a, b) => a + b.remaining_quantity, 0);
    if (lotTotal > s.stock_quantity) {
      exceptions.push(
        `lots exceed stock variant=${s.variant_id} wh=${s.warehouse_id} lots=${lotTotal} stock=${s.stock_quantity} (oldest lots used)`,
      );
    }
    if (left > 0) {
      lines.push({
        variantId: s.variant_id,
        quantity: left,
        batchNumber: `OPENING-W${s.warehouse_id}`,
        unitCost: lastCost.get(s.variant_id) ?? null,
        legacyBatchId: null,
      });
    }
  }
  return { perWarehouse, exceptions };
}
