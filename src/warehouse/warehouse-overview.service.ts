import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const TZ = 'Asia/Ho_Chi_Minh';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

type Row = Record<string, unknown>;

export interface OverviewQuery {
  from?: string;
  to?: string;
  warehouseId?: string | number;
}

/** Today's date (YYYY-MM-DD) in the business time zone. */
export function businessToday(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(now);
}

/** Validates from/to (inclusive business days); defaults to the last 30 days. */
export function overviewRange(q: OverviewQuery, now = new Date()) {
  const to = q.to || businessToday(now);
  let from = q.from;
  if (!from) {
    const d = new Date(`${to}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 29);
    from = d.toISOString().slice(0, 10);
  }
  if (
    !DAY.test(from) ||
    !DAY.test(to) ||
    Number.isNaN(Date.parse(from)) ||
    Number.isNaN(Date.parse(to))
  )
    throw new BadRequestException('from/to phải có dạng YYYY-MM-DD');
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1) throw new BadRequestException('from phải trước hoặc bằng to');
  if (days > MAX_DAYS) throw new BadRequestException(`Khoảng ngày tối đa ${MAX_DAYS} ngày`);
  return { from, to };
}

export function overviewWarehouse(value: OverviewQuery['warehouseId']) {
  if (value === undefined || value === null || value === '') return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new BadRequestException('warehouseId không hợp lệ');
  return id;
}

/*
 * Current balance per (variant, warehouse) from product_detail_inventory, valued at the latest purchase cost
 * (last import receipt line that is not an order cancellation, since those carry the sale price).
 * $1 = warehouseId or NULL for all warehouses.
 */
const STOCK_CTE = `
cost AS (
  SELECT DISTINCT ON (i.product_detail_id) i.product_detail_id AS variant_id, i.unit_cost
  FROM inventory_receipt_items i JOIN inventory_receipts r ON r.receipt_id = i.receipt_id
  WHERE r.type = 'import' AND COALESCE(r.reference_no, '') NOT LIKE 'ORDER-%' AND i.product_detail_id IS NOT NULL
  ORDER BY i.product_detail_id, r.created_at DESC, i.item_id DESC
),
stock AS (
  SELECT inv.product_detail_id AS variant_id, inv.warehouse_id, w.warehouse_name,
    inv.stock_quantity AS quantity,
    COALESCE(d.low_stock_threshold, NULLIF(inv.safety_stock, 0)) AS minimum,
    d.name AS variant_name, p.product_name, p.category_id, c.category_name,
    COALESCE(u.name, 'Chưa có đơn vị') AS unit,
    cost.unit_cost, inv.stock_quantity * cost.unit_cost AS value
  FROM product_detail_inventory inv
  JOIN product_details d ON d.product_detail_id = inv.product_detail_id AND d.deleted_at IS NULL
  JOIN products p ON p.product_id = d.product_id
  JOIN warehouses w ON w.warehouse_id = inv.warehouse_id
  LEFT JOIN categories c ON c.category_id = p.category_id
  LEFT JOIN product_units u ON u.unit_id = d.unit_id
  LEFT JOIN cost ON cost.variant_id = inv.product_detail_id
  WHERE $1::int IS NULL OR inv.warehouse_id = $1
)`;

/*
 * Stock movements rebuilt from documents. inventory_transactions is not complete: order confirmation exports
 * through inventory_receipts(type='export') without writing a transaction row.
 * Transfers leave the source on creation and reach the target when received.
 */
const MOVES_CTE = `
moves_all AS (
  SELECT r.warehouse_id, i.product_detail_id AS variant_id, r.created_at::timestamptz AS at,
    CASE WHEN r.type = 'export' THEN -i.quantity ELSE i.quantity END AS qty,
    COALESCE(r.reference_no, '') LIKE 'ORDER-%' AS by_order
  FROM inventory_receipts r JOIN inventory_receipt_items i ON i.receipt_id = r.receipt_id
  WHERE i.product_detail_id IS NOT NULL
  UNION ALL
  SELECT s.warehouse_id, i.product_detail_id, s.created_at::timestamptz, -i.quantity, false
  FROM inventory_issues s JOIN inventory_issue_items i ON i.issue_id = s.issue_id
  UNION ALL
  SELECT t.from_warehouse, i.product_detail_id, t.created_at::timestamptz, -i.quantity, false
  FROM inventory_transfers t JOIN inventory_transfer_items i ON i.transfer_id = t.transfer_id
  UNION ALL
  SELECT t.to_warehouse, i.product_detail_id, t.received_at::timestamptz, i.quantity, false
  FROM inventory_transfers t JOIN inventory_transfer_items i ON i.transfer_id = t.transfer_id
  WHERE t.status = 'RECEIVED' AND t.received_at IS NOT NULL
),
moves AS (
  SELECT m.*, (m.at AT TIME ZONE '${TZ}')::date AS day FROM moves_all m
  WHERE $1::int IS NULL OR m.warehouse_id = $1
)`;

/** Số liệu "Tổng quan kho" theo cùng bộ chỉ số với màn tổng quan kho của FE_Kido_MBH. */
@Injectable()
export class WarehouseOverviewService {
  constructor(private readonly db: DataSource) {}

  async overview(q: OverviewQuery) {
    const { from, to } = overviewRange(q);
    const warehouseId = overviewWarehouse(q.warehouseId);
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const run = (sql: string, params: unknown[] = [warehouseId]) => m.query<Row[]>(sql, params);
      const [
        summaryRows,
        quantityByUnit,
        pendingRows,
        movementTrend,
        valueHistory,
        categoryShare,
        topOutgoing,
        restockRows,
        coverage,
      ] = await Promise.all([
        run(`WITH ${STOCK_CTE} SELECT
          COUNT(DISTINCT variant_id)::int AS "totalProducts",
          COALESCE(SUM(value), 0) AS "inventoryValue",
          COUNT(*) FILTER (WHERE unit_cost IS NULL AND quantity <> 0)::int AS "missingCostRows",
          COUNT(*) FILTER (WHERE quantity <= 0)::int AS "outOfStockRows",
          COUNT(DISTINCT variant_id) FILTER (WHERE minimum IS NOT NULL AND quantity > 0 AND quantity < minimum)::int AS "lowStockProducts",
          COUNT(DISTINCT variant_id) FILTER (WHERE minimum IS NOT NULL)::int AS "configuredMinimumProducts"
          FROM stock`),
        run(
          `WITH ${STOCK_CTE} SELECT unit, SUM(quantity) AS quantity FROM stock GROUP BY unit ORDER BY unit`,
        ),
        run(`SELECT
          (SELECT COUNT(*)::int FROM inventory_transfers t WHERE t.status = 'IN_TRANSIT'
            AND ($1::int IS NULL OR t.from_warehouse = $1 OR t.to_warehouse = $1)) AS "inTransitTransfers",
          (SELECT COUNT(*)::int FROM orders o WHERE o.status = 'Pending') AS "pendingOrders"`),
        run(
          `WITH ${MOVES_CTE} SELECT m.day::text AS day, COALESCE(u.name, 'Chưa có đơn vị') AS unit,
            SUM(GREATEST(m.qty, 0)) AS incoming, SUM(GREATEST(-m.qty, 0)) AS outgoing
          FROM moves m LEFT JOIN product_details d ON d.product_detail_id = m.variant_id
          LEFT JOIN product_units u ON u.unit_id = d.unit_id
          WHERE m.day BETWEEN $2::date AND $3::date GROUP BY m.day, u.name ORDER BY 1, 2`,
          [warehouseId, from, to],
        ),
        // Rebuilt from today's balance minus later movements, valued at today's cost: an estimate, not book value.
        run(
          `WITH ${STOCK_CTE}, ${MOVES_CTE},
          days AS (SELECT generate_series($2::date, $3::date, '1 day'::interval)::date AS day),
          daily AS (SELECT m.day, SUM(m.qty * COALESCE(c.unit_cost, 0)) AS delta
            FROM moves m LEFT JOIN cost c ON c.variant_id = m.variant_id GROUP BY m.day),
          now_value AS (SELECT COALESCE(SUM(value), 0) AS value FROM stock),
          covered AS (SELECT MIN(day) AS day FROM moves)
          SELECT d.day::text AS day,
            CASE WHEN d.day >= covered.day THEN now_value.value - COALESCE((SELECT SUM(delta) FROM daily WHERE daily.day > d.day), 0) END AS value
          FROM days d CROSS JOIN now_value CROSS JOIN covered ORDER BY d.day`,
          [warehouseId, from, to],
        ),
        run(`WITH ${STOCK_CTE} SELECT COALESCE(category_name, 'Chưa phân nhóm') AS name, SUM(value) AS value
          FROM stock GROUP BY category_id, category_name HAVING SUM(value) > 0 ORDER BY value DESC`),
        run(
          `WITH ${MOVES_CTE} SELECT m.variant_id AS "variantId",
            MAX(CASE WHEN d.name IS NULL OR d.name = '' OR d.name = p.product_name THEN p.product_name ELSE p.product_name || ' · ' || d.name END) AS name,
            COALESCE(MAX(u.name), 'Chưa có đơn vị') AS unit, SUM(-m.qty) AS quantity
          FROM moves m JOIN product_details d ON d.product_detail_id = m.variant_id JOIN products p ON p.product_id = d.product_id
          LEFT JOIN product_units u ON u.unit_id = d.unit_id
          WHERE m.by_order AND m.day BETWEEN $2::date AND $3::date
          GROUP BY m.variant_id HAVING SUM(-m.qty) > 0 ORDER BY quantity DESC, m.variant_id LIMIT 30`,
          [warehouseId, from, to],
        ),
        run(`WITH ${STOCK_CTE} SELECT variant_id AS "variantId", warehouse_id AS "warehouseId",
            CASE WHEN variant_name IS NULL OR variant_name = '' OR variant_name = product_name THEN product_name ELSE product_name || ' · ' || variant_name END AS name,
            warehouse_name AS "warehouseName", quantity, minimum, unit
          FROM stock WHERE quantity <= 0 OR (minimum IS NOT NULL AND quantity < minimum)
          ORDER BY quantity ASC, (minimum - quantity) DESC NULLS LAST, variant_id LIMIT 12`),
        run(`WITH ${MOVES_CTE} SELECT MIN(day)::text AS "firstMovementAt" FROM moves`),
      ]);
      return {
        generatedAt: new Date().toISOString(),
        from,
        to,
        warehouseId,
        summary: { ...summaryRows[0], ...pendingRows[0] },
        quantityByUnit,
        movementTrend,
        valueHistory,
        categoryShare,
        topOutgoing,
        restock: restockRows,
        coverage: coverage[0],
        valuationBasis: 'LAST_PURCHASE_COST',
      };
    });
  }
}
