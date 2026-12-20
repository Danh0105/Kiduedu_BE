import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FinanceRangeDto, FinanceVouchersQueryDto } from './dto/finance-query.dto';

export type MoneyVoucherType = 'RECEIPT' | 'PAYMENT';

export interface MoneyVoucherRow {
  id: string;
  type: MoneyVoucherType;
  code: string;
  time: string;
  reference: { type: 'ORDER' | 'INVENTORY_RECEIPT'; id: string; code: string };
  object: string | null;
  amount: number;
  paymentMethod: string | null;
  description: string;
}

/** Một dòng của CTE v (xem VOUCHERS_CTE). */
interface VoucherSqlRow {
  type: MoneyVoucherType;
  ref_type: 'ORDER' | 'INVENTORY_RECEIPT';
  ref_id: string;
  ref_code: string;
  at: Date | string;
  amount: string | null;
  payment_method: string | null;
  object: string | null;
  description: string;
}

/**
 * Thu/chi được suy ra từ dữ liệu sẵn có (không có bảng phiếu riêng):
 * - Phiếu thu (PT): đơn đã thu tiền — payment_status Paid, hoặc đơn COD đã Hoàn tất. Bỏ đơn đã hủy.
 * - Phiếu chi (PC): phiếu nhập kho mua hàng (type import, lý do PURCHASE hoặc trống) có tổng tiền > 0.
 */
const VOUCHERS_CTE = `
WITH v AS (
  SELECT
    'RECEIPT'::text AS type,
    'ORDER'::text AS ref_type,
    o.id::text AS ref_id,
    'DH' || LPAD(o.id::text, 4, '0') AS ref_code,
    o.order_date AS at,
    COALESCE(o.total_amount, 0)::numeric AS amount,
    o.payment_method::text AS payment_method,
    COALESCE(NULLIF(o.invoice_name, ''), NULLIF(c.full_name, ''), NULLIF(o.recipient_name, ''), NULLIF(u.username, ''), 'Khách lẻ') AS object,
    'Thu tiền bán hàng theo đơn hàng ' || 'DH' || LPAD(o.id::text, 4, '0') AS description
  FROM orders o
  LEFT JOIN customers c ON c.id = o.customer_id
  LEFT JOIN users u ON u.user_id = o.user_id
  WHERE o.status <> 'Cancelled'
    AND (o.payment_status IN ('Paid', 'PAID') OR (o.payment_method = 'cod' AND o.status = 'Completed'))
  UNION ALL
  SELECT
    'PAYMENT'::text,
    'INVENTORY_RECEIPT'::text,
    r.receipt_id::text,
    r.receipt_code,
    COALESCE(r.receipt_date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh', r.created_at),
    COALESCE(r.total_amount, 0)::numeric,
    NULL::text,
    s.supplier_name,
    COALESCE(NULLIF(r.note, ''), 'Chi mua hàng' || COALESCE(' nhà cung cấp ' || s.supplier_name, '') || ' theo phiếu nhập ' || r.receipt_code)
  FROM inventory_receipts r
  LEFT JOIN suppliers s ON s.supplier_id = r.supplier_id
  WHERE r.type = 'import'
    AND COALESCE(r.reason_code, 'PURCHASE') = 'PURCHASE'
    AND COALESCE(r.total_amount, 0) > 0
)`;

@Injectable()
export class FinanceService {
  constructor(private readonly dataSource: DataSource) {}

  private where(range: FinanceRangeDto, extra?: { type?: MoneyVoucherType; search?: string }) {
    const clauses: string[] = [];
    const params: unknown[] = [];
    const local = `(v.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
    if (range.from) {
      params.push(range.from.slice(0, 10));
      clauses.push(`${local} >= $${params.length}::date`);
    }
    if (range.to) {
      params.push(range.to.slice(0, 10));
      clauses.push(`${local} <= $${params.length}::date`);
    }
    if (extra?.type) {
      params.push(extra.type);
      clauses.push(`v.type = $${params.length}`);
    }
    const search = extra?.search?.trim();
    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      clauses.push(`(v.ref_code ILIKE ${p} OR v.object ILIKE ${p} OR v.description ILIKE ${p})`);
    }
    return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
  }

  async summary(range: FinanceRangeDto) {
    const { sql, params } = this.where(range);
    const rows: { type: MoneyVoucherType; count: string; total: string }[] =
      await this.dataSource.query(
        `${VOUCHERS_CTE} SELECT v.type, COUNT(*) AS count, COALESCE(SUM(v.amount), 0) AS total FROM v ${sql} GROUP BY v.type`,
        params,
      );
    const pick = (type: MoneyVoucherType) => rows.find((r) => r.type === type);
    const totalReceipt = Number(pick('RECEIPT')?.total ?? 0);
    const totalPayment = Number(pick('PAYMENT')?.total ?? 0);
    return {
      from: range.from ?? null,
      to: range.to ?? null,
      totalReceipt,
      totalPayment,
      net: totalReceipt - totalPayment,
      receiptCount: Number(pick('RECEIPT')?.count ?? 0),
      paymentCount: Number(pick('PAYMENT')?.count ?? 0),
    };
  }

  async vouchers(query: FinanceVouchersQueryDto) {
    const type: MoneyVoucherType | undefined =
      query.voucherType === 'RECEIVED'
        ? 'RECEIPT'
        : query.voucherType === 'PAID'
          ? 'PAYMENT'
          : undefined;
    const page = query.page ?? 1;
    const size = query.size ?? 50;
    const { sql, params } = this.where(query, { type, search: query.search });

    const [rows, countRows] = await Promise.all([
      this.dataSource.query<VoucherSqlRow[]>(
        `${VOUCHERS_CTE} SELECT v.* FROM v ${sql} ORDER BY v.at DESC, v.ref_id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, size, (page - 1) * size],
      ),
      this.dataSource.query<{ total: string }[]>(
        `${VOUCHERS_CTE} SELECT COUNT(*) AS total FROM v ${sql}`,
        params,
      ),
    ]);

    const data: MoneyVoucherRow[] = rows.map((r) => ({
      id: `${r.type}-${r.ref_id}`,
      type: r.type,
      code: `${r.type === 'RECEIPT' ? 'PT' : 'PC'}-${r.ref_code}`,
      time: r.at instanceof Date ? r.at.toISOString() : r.at,
      reference: { type: r.ref_type, id: r.ref_id, code: r.ref_code },
      object: r.object ?? null,
      amount: Number(r.amount ?? 0),
      paymentMethod: r.payment_method ?? null,
      description: r.description,
    }));

    return { data, total: Number(countRows[0]?.total ?? 0), page, size };
  }
}
