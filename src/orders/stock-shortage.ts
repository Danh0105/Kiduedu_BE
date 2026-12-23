import type { DataSource, EntityManager } from 'typeorm';

type Db = Pick<DataSource | EntityManager, 'query'>;

/** Hết hàng vẫn cho đặt: cộng số ngày này vào ngày giao dự kiến để kho kịp nhập hàng. */
export const BACKORDER_DAYS = 3;

/**
 * Số lượng các đơn đang giữ chỗ: chưa xuất kho (kho trừ khi đơn sang Shipping) và chắc chắn mua
 * (COD hoặc đã trả tiền). Đơn online chưa trả tiền không tính, để không nhập hàng cho đơn bị bỏ.
 */
const OPEN_DEMAND = `
  SELECT i.product_detail_id AS variant_id, SUM(i.quantity)::int AS needed,
         COUNT(DISTINCT o.id)::int AS order_count, MIN(o.created_at) AS oldest_order_at,
         json_agg(DISTINCT o.id) AS order_ids
    FROM order_items i JOIN orders o ON o.id = i.order_id
   WHERE o.status IN ('Pending', 'Confirmed')
     AND (o.payment_method = 'cod' OR o.payment_status = 'Paid')
   GROUP BY i.product_detail_id`;

const ON_HAND = `
  SELECT product_detail_id AS variant_id, SUM(stock_quantity)::int AS on_hand
    FROM product_detail_inventory GROUP BY product_detail_id`;

/** Số ngày hẹn thêm: BACKORDER_DAYS nếu có dòng nào không đủ hàng sau khi trừ các đơn đặt trước, ngược lại 0. */
export async function backorderDays(
  db: Db,
  lines: { variantId: number; quantity: number }[],
): Promise<number> {
  const wanted = new Map<number, number>();
  for (const { variantId, quantity } of lines)
    wanted.set(Number(variantId), (wanted.get(Number(variantId)) ?? 0) + Number(quantity));
  const rows: { variant_id: number; free: number }[] = await db.query(
    `SELECT v.id AS variant_id, COALESCE(s.on_hand, 0) - COALESCE(d.needed, 0) AS free
       FROM unnest($1::int[]) AS v(id)
       LEFT JOIN (${ON_HAND}) s ON s.variant_id = v.id
       LEFT JOIN (${OPEN_DEMAND}) d ON d.variant_id = v.id`,
    [[...wanted.keys()]],
  );
  return rows.some((row) => row.free < wanted.get(row.variant_id)!) ? BACKORDER_DAYS : 0;
}

/** Hàng còn thiếu của mọi đơn đang mở, gộp theo SKU để kho nhập một lần từ nhà cung cấp. */
export function listShortages(db: Db): Promise<unknown[]> {
  return db.query(
    `SELECT d.variant_id AS "variantId", p.product_id AS "productId", p.product_name AS "productName",
            v.name AS "variantName", p.image, COALESCE(s.on_hand, 0) AS "onHand", d.needed,
            d.needed - COALESCE(s.on_hand, 0) AS missing, d.order_count AS "orderCount",
            d.oldest_order_at AS "oldestOrderAt", d.order_ids AS "orderIds"
       FROM (${OPEN_DEMAND}) d
       JOIN product_details v ON v.product_detail_id = d.variant_id
       JOIN products p ON p.product_id = v.product_id
       LEFT JOIN (${ON_HAND}) s ON s.variant_id = d.variant_id
      WHERE d.needed > COALESCE(s.on_hand, 0)
      ORDER BY d.oldest_order_at`,
  );
}

export function addDays(time: string | null | undefined, days: number): string | null {
  return time ? new Date(new Date(time).getTime() + days * 86_400_000).toISOString() : null;
}
