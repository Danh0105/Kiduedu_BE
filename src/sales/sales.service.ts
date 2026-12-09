import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { orderCode } from 'src/common/document-number/document-rules';
import { CustomersService } from 'src/customers/customers.service';
import { Customer } from 'src/customers/entities/customer.entity';
import { CustomerSale } from 'src/customers/entities/customer-sale.entity';
import { OrderStatus } from 'src/orders/order-status.enum';
import type { CreateSaleCustomerDto, SalePageQueryDto } from './sales.dto';

export const SALE_ROLE = 'SALE';
const TZ = 'Asia/Ho_Chi_Minh';

/** [from, to) của tháng YYYY-MM theo giờ Việt Nam, dạng SQL dùng được với timestamptz. */
export function monthRange(month?: string) {
  const now = new Date(Date.now() + 7 * 3600_000); // giờ VN
  const value = month ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const [y, m] = value.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { month: value, from: `${value}-01 00:00:00+07`, to: `${next}-01 00:00:00+07` };
}

export interface SaleKpi {
  month: string;
  /** Khách được ghi nhận giới thiệu trong tháng. */
  newCustomers: number;
  /** Tổng khách sale đang giới thiệu (mọi thời điểm). */
  totalCustomers: number;
  /** Đơn trong tháng, không tính đơn huỷ. */
  orders: number;
  completedOrders: number;
  /** Doanh thu đơn hoàn thành trong tháng. */
  revenue: number;
  /** Giá trị đơn chưa hoàn thành (chưa huỷ) trong tháng. */
  pendingRevenue: number;
}

const KPI_SELECT = `
  (SELECT COUNT(*) FROM customer_sale cs WHERE cs.sale_id = s.sale_id
     AND cs.created_at >= $2::timestamptz AND cs.created_at < $3::timestamptz)::int AS "newCustomers",
  (SELECT COUNT(*) FROM customer_sale cs WHERE cs.sale_id = s.sale_id)::int AS "totalCustomers",
  COUNT(o.id) FILTER (WHERE o.status <> $4)::int AS orders,
  COUNT(o.id) FILTER (WHERE o.status = $5)::int AS "completedOrders",
  COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = $5), 0)::float8 AS revenue,
  COALESCE(SUM(o.total_amount) FILTER (WHERE o.status NOT IN ($4, $5)), 0)::float8 AS "pendingRevenue"
`;

const KPI_ORDERS_JOIN = `
  LEFT JOIN orders o ON o.sale_id = s.sale_id
    AND o.order_date >= $2::timestamptz AND o.order_date < $3::timestamptz
`;

@Injectable()
export class SalesService {
  constructor(
    private readonly db: DataSource,
    private readonly customers: CustomersService,
  ) {}

  /* ================= SALE (của chính mình) ================= */

  async kpi(saleId: number, month?: string): Promise<SaleKpi> {
    const r = monthRange(month);
    const [row] = await this.db.query<Omit<SaleKpi, 'month'>[]>(
      `SELECT ${KPI_SELECT}
       FROM (SELECT $1::int AS sale_id) s
       ${KPI_ORDERS_JOIN}
       GROUP BY s.sale_id`,
      [saleId, r.from, r.to, OrderStatus.Cancelled, OrderStatus.Completed],
    );
    return { month: r.month, ...row };
  }

  /** Khách sale đã giới thiệu, kèm số đơn / doanh thu (đơn hoàn thành) mọi thời điểm. */
  async customersOf(saleId: number, { keyword, page, limit }: SalePageQueryDto) {
    const search = keyword?.trim();
    const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null;
    const [{ data, totalItems }] = await this.db.query<{ data: unknown[]; totalItems: string }[]>(
      `WITH matched AS (
         SELECT c.id AS "customerId", c.full_name AS "fullName", c.phone, c.email,
           cs.created_at AS "referredAt"
         FROM customer_sale cs
         JOIN customers c ON c.id = cs.customer_id
         WHERE cs.sale_id = $1
           AND ($2::text IS NULL OR c.full_name ILIKE $2 OR c.phone ILIKE $2 OR c.email ILIKE $2)
       ), page AS (
         SELECT * FROM matched ORDER BY "referredAt" DESC, "customerId" DESC LIMIT $3 OFFSET $4
       )
       SELECT (SELECT COUNT(*) FROM matched) AS "totalItems",
         COALESCE((SELECT json_agg(x ORDER BY x."referredAt" DESC, x."customerId" DESC) FROM (
           SELECT p.*,
             (SELECT COUNT(*) FROM orders o WHERE o.customer_id = p."customerId"
                AND o.sale_id = $1 AND o.status <> $5)::int AS "orderCount",
             (SELECT COALESCE(SUM(o.total_amount), 0) FROM orders o WHERE o.customer_id = p."customerId"
                AND o.sale_id = $1 AND o.status = $6)::float8 AS revenue,
             (SELECT MAX(o.order_date) FROM orders o WHERE o.customer_id = p."customerId"
                AND o.sale_id = $1) AS "lastOrderAt"
           FROM page p
         ) x), '[]'::json) AS data`,
      [saleId, pattern, limit, (page - 1) * limit, OrderStatus.Cancelled, OrderStatus.Completed],
    );
    const total = Number(totalItems);
    return { data, meta: { totalItems: total, totalPages: Math.ceil(total / limit), page, limit } };
  }

  /** Đơn sale phụ trách (orders.sale_id) trong tháng. */
  async ordersOf(saleId: number, { month, keyword, page, limit }: SalePageQueryDto) {
    const r = monthRange(month);
    const search = keyword?.trim();
    const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null;
    const [{ data, totalItems }] = await this.db.query<
      { data: { id: number }[] | null; totalItems: string }[]
    >(
      `WITH matched AS (
         SELECT o.id, o.order_date AS "orderDate", o.status, o.payment_status AS "paymentStatus",
           o.payment_method AS "paymentMethod", o.total_amount::float8 AS "totalAmount",
           c.id AS "customerId", c.full_name AS "customerName", c.phone AS "customerPhone"
         FROM orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         WHERE o.sale_id = $1 AND o.order_date >= $2::timestamptz AND o.order_date < $3::timestamptz
           AND ($4::text IS NULL OR c.full_name ILIKE $4 OR c.phone ILIKE $4)
       )
       SELECT (SELECT COUNT(*) FROM matched) AS "totalItems",
         (SELECT json_agg(x) FROM (
            SELECT * FROM matched ORDER BY "orderDate" DESC, id DESC LIMIT $5 OFFSET $6
         ) x) AS data`,
      [saleId, r.from, r.to, pattern, limit, (page - 1) * limit],
    );
    const total = Number(totalItems);
    return {
      month: r.month,
      data: (data ?? []).map((o) => ({ ...o, code: orderCode(o.id) })),
      meta: { totalItems: total, totalPages: Math.ceil(total / limit), page, limit },
    };
  }

  /**
   * Sale nhập khách mình giới thiệu (theo SĐT).
   * - SĐT mới: tạo hồ sơ khách (source 'sale') và gán cho sale.
   * - SĐT đã có: chỉ nhận được khi khách chưa thuộc sale nào và chưa từng đặt đơn
   *   (khách cũ đã mua không tính là khách sale kéo về).
   */
  async addCustomer(saleId: number, dto: CreateSaleCustomerDto) {
    const phone = this.customers.requirePhone(dto.phone);
    return this.db.transaction(async (m) => {
      const existing = await this.customers.findByPhone(m, phone);
      if (existing) {
        const owner = await m.getRepository(CustomerSale).findOneBy({ customerId: existing.id });
        if (owner) {
          throw new ConflictException(
            owner.saleId === saleId
              ? 'Khách này đã nằm trong danh sách của bạn'
              : 'Khách này đã được sale khác giới thiệu',
          );
        }
        const [{ count }] = await m.query<{ count: string }[]>(
          'SELECT COUNT(*) AS count FROM orders WHERE customer_id = $1',
          [existing.id],
        );
        if (Number(count) > 0) {
          throw new ConflictException('Khách này đã mua hàng trước đó, không thể nhận làm khách giới thiệu');
        }
      }
      const customer: Customer =
        existing ??
        (await this.customers.findOrCreateByPhone(m, {
          phone,
          fullName: dto.fullName,
          email: dto.email,
          source: 'sale',
        }));
      const repo = m.getRepository(CustomerSale);
      const link = await repo.save(
        repo.create({ customerId: customer.id, saleId, createdBy: saleId, updatedBy: saleId }),
      );
      return {
        customerId: customer.id,
        fullName: customer.fullName,
        phone: customer.phone,
        email: customer.email,
        referredAt: link.createdAt,
      };
    });
  }

  /* ================= ADMIN ================= */

  /** Danh sách tài khoản sale + KPI tháng. */
  async listSales(month?: string) {
    const r = monthRange(month);
    const data = await this.db.query(
      `SELECT u.user_id AS "saleId", u.username, u.email, u.phone_number AS phone,
         ${KPI_SELECT}
       FROM users u
       JOIN roles ro ON ro.id = u.role_id AND upper(ro.name) = '${SALE_ROLE}'
       CROSS JOIN LATERAL (SELECT u.user_id AS sale_id) s
       ${KPI_ORDERS_JOIN}
       WHERE $1::int IS NULL
       GROUP BY u.user_id, s.sale_id
       ORDER BY revenue DESC, u.user_id`,
      [null, r.from, r.to, OrderStatus.Cancelled, OrderStatus.Completed],
    );
    return { month: r.month, data };
  }

  /** Gán khách cho sale (ghi đè sale cũ) hoặc bỏ gán. Không đổi sale_id của các đơn đã tạo. */
  async assign(customerId: number, saleId: number | null, adminId: number | null) {
    return this.db.transaction(async (m) => {
      const customer = await m.getRepository(Customer).findOneBy({ id: customerId });
      if (!customer) throw new NotFoundException('Khách hàng không tồn tại');
      const repo = m.getRepository(CustomerSale);
      if (saleId === null) {
        await repo.delete({ customerId });
        return { customerId, saleId: null };
      }
      const [sale] = await m.query<unknown[]>(
        `SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.user_id = $1 AND upper(r.name) = '${SALE_ROLE}'`,
        [saleId],
      );
      if (!sale) throw new BadRequestException('Tài khoản không phải sale');
      const current = await repo.findOneBy({ customerId });
      if (current) {
        await repo.update({ customerId }, { saleId, updatedBy: adminId });
      } else {
        await repo.save(repo.create({ customerId, saleId, createdBy: adminId, updatedBy: adminId }));
      }
      return { customerId, saleId };
    });
  }
}
