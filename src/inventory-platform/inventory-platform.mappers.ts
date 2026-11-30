/** Pure mapping helpers between Inventory Platform payloads and the legacy shapes the FE expects. */

export interface PlatformMovement {
  id: string;
  seq: string;
  lineNo?: number;
  documentId?: string;
  documentNo?: string;
  documentType?: string;
  movementType: string;
  warehouseId: string;
  itemId: string;
  batchId?: string | null;
  quantity: string;
  onHandBefore?: string;
  onHandAfter?: string;
  occurredAt?: string;
  createdAt?: string;
}

export interface LegacyTransactionRow {
  transactionId: number;
  createdAt: string;
  warehouseId: number | null;
  variantId: number;
  transactionType: string;
  referenceType: string;
  referenceNo: string | null;
  quantity: number;
  stockBefore: number;
  stockAfter: number;
}

/** Legacy transactionType label for a platform movement (FE labels: IMPORT, EXPORT, TRANSFER_OUT, TRANSFER_IN, ADJUSTMENT, RETURN, OPENING). */
export function transactionTypeOf(movementType: string, documentType?: string): string {
  switch (movementType) {
    case 'TRANSFER_OUT':
    case 'TRANSFER_IN':
      return movementType;
    case 'ADJUST_IN':
    case 'ADJUST_OUT':
      return 'ADJUSTMENT';
    case 'REVERSAL_IN':
    case 'REVERSAL_OUT':
      return 'REVERSAL';
    case 'IN':
      if (documentType === 'OPENING') return 'OPENING';
      if (documentType === 'CUSTOMER_RETURN') return 'RETURN';
      return 'IMPORT';
    case 'OUT':
      return 'EXPORT';
    default:
      return movementType;
  }
}

/**
 * Build the legacy /inventory-transactions rows (newest first) for one variant.
 * Platform onHandBefore/After are per stock key (batch); the FE shows per-warehouse stock,
 * so running totals are recomputed per warehouse from the full ascending movement list.
 */
export function buildHistory(
  variantId: number,
  movementsAsc: PlatformMovement[],
  warehouseLocalId: (platformWarehouseId: string) => number | null,
): LegacyTransactionRow[] {
  const running = new Map<string, number>();
  const rows: LegacyTransactionRow[] = [];
  for (const m of [...movementsAsc].sort((a, b) => Number(a.seq) - Number(b.seq))) {
    const qty = toInt(m.quantity);
    const before = running.get(m.warehouseId) ?? 0;
    const after = before + qty;
    running.set(m.warehouseId, after);
    rows.push({
      transactionId: Number(m.seq),
      createdAt: m.occurredAt ?? m.createdAt ?? new Date(0).toISOString(),
      warehouseId: warehouseLocalId(m.warehouseId),
      variantId,
      transactionType: transactionTypeOf(m.movementType, m.documentType),
      referenceType: m.documentType ?? 'DOCUMENT',
      referenceNo: m.documentNo ?? null,
      quantity: qty,
      stockBefore: before,
      stockAfter: after,
    });
  }
  return rows.reverse();
}

/** Weighted unit cost per document line from the movements of an export/transfer and known batch costs. */
export function weightedCostByLine(
  movements: Pick<PlatformMovement, 'lineNo' | 'batchId' | 'quantity'>[],
  batchCost: (batchId: string) => number | null | undefined,
): Map<number, number | null> {
  const acc = new Map<number, { qty: number; cost: number; unknown: boolean }>();
  for (const m of movements) {
    if (m.lineNo == null) continue;
    const q = Math.abs(Number(m.quantity));
    const c = m.batchId ? batchCost(m.batchId) : null;
    const cur = acc.get(m.lineNo) ?? { qty: 0, cost: 0, unknown: false };
    cur.qty += q;
    if (c == null) cur.unknown = true;
    else cur.cost += c * q;
    acc.set(m.lineNo, cur);
  }
  const out = new Map<number, number | null>();
  for (const [line, v] of acc)
    out.set(line, v.unknown || v.qty === 0 ? null : round2(v.cost / v.qty));
  return out;
}

/** Platform quantities are decimal strings; this integration only uses whole units (base unit pcs). */
export function toInt(q: string | number | null | undefined): number {
  const n = Number(q ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export function qty(n: number): string {
  if (!Number.isInteger(n) || n <= 0)
    throw new Error(`quantity must be a positive integer, got ${n}`);
  return String(n);
}

export function money(n: number | string | null | undefined): string | undefined {
  if (n == null || n === '') return undefined;
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return undefined;
  return v.toFixed(2).replace(/\.?0+$/, '') || '0';
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
