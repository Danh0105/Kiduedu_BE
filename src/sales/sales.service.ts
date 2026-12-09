import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CustomerAddressService } from 'src/customer-address/customer-address.service';
import { CustomerType } from 'src/customers/entities/customer.entity';
import { CheckoutService } from 'src/orders/checkout.service';
import { TaxInformationService } from 'src/tax-information/tax-information.service';
import { orderCode } from 'src/common/document-number/document-rules';
import { CustomersService } from 'src/customers/customers.service';
import { Customer } from 'src/customers/entities/customer.entity';
import { CustomerSale } from 'src/customers/entities/customer-sale.entity';
import { OrderStatus } from 'src/orders/order-status.enum';
import type {
  CreateSaleCustomerDto,
  CreateSaleOrderDto,
  SalePageQueryDto,
  SaleProductQueryDto,
} from './sales.dto';

export const SALE_ROLE = 'SALE';
export const SALE_PAYMENT_METHODS: string[] = ['cod', 'vietqr'];
const TZ = 'Asia/Ho_Chi_Minh';

/** [from, to) của tháng YYYY-MM theo giờ Việt Nam, dạng SQL dùng được với timestamptz. */
export function monthRange(month?: string) {
  const now = new Date(Date.now() + 7 * 3600_000); // giờ VN
  const value =
    month ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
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
    private readonly addresses: CustomerAddressService,
    private readonly taxInformation: TaxInformationService,
    private readonly checkout: CheckoutService,
  ) {}

  /** Khách phải thuộc sale này (customer_sale). */
  async assertOwnCustomer(saleId: number, customerId: number) {
    const [row] = await this.db.query<{ ok: boolean }[]>(
      'SELECT true AS ok FROM customer_sale WHERE customer_id = $1 AND sale_id = $2',
      [customerId, saleId],
    );
    if (!row) throw new NotFoundException('Khách hàng không có trong danh sách của bạn');
  }

  /** Chi tiết khách của sale: sổ địa chỉ, thông tin xuất hoá đơn, 10 đơn gần nhất do sale phụ trách. */
  async customerDetail(saleId: number, customerId: number) {
    await this.assertOwnCustomer(saleId, customerId);
    const [row] = await this.db.query<{ detail: Record<string, unknown> }[]>(
      `SELECT json_build_object(
         'customerId', c.id, 'fullName', c.full_name, 'phone', c.phone, 'email', c.email,
         'customerType', c.customer_type, 'referredAt', cs.created_at,
         'addresses', COALESCE((
           SELECT json_agg(json_build_object(
             'id', a.id, 'label', a.label, 'fullName', a.full_name, 'phoneNumber', a.phone_number,
             'street', a.street, 'ward', a.ward, 'district', a.district, 'city', a.city,
             'isDefault', a.is_default
           ) ORDER BY a.is_default DESC, a.created_at DESC, a.id DESC)
           FROM customer_address a WHERE a.customer_id = c.id), '[]'::json),
         'taxInformation', COALESCE((
           SELECT json_agg(json_build_object(
             'id', t.id, 'buyerType', t.buyer_type, 'name', t.name, 'taxCode', t.tax_code,
             'address', t.address, 'email', t.email, 'buyerName', t.buyer_name, 'isDefault', t.is_default
           ) ORDER BY t.is_default DESC, t.created_at DESC, t.id DESC)
           FROM tax_information t WHERE t.customer_id = c.id), '[]'::json),
         'recentOrders', COALESCE((
           SELECT json_agg(r ORDER BY r."orderDate" DESC, r.id DESC) FROM (
             SELECT o.id, o.order_date AS "orderDate", o.status, o.payment_status AS "paymentStatus",
               o.total_amount::float8 AS "totalAmount"
             FROM orders o WHERE o.customer_id = c.id AND o.sale_id = $2
             ORDER BY o.order_date DESC, o.id DESC LIMIT 10) r), '[]'::json)
       ) AS detail
       FROM customers c JOIN customer_sale cs ON cs.customer_id = c.id
       WHERE c.id = $1`,
      [customerId, saleId],
    );
    const detail = row.detail as { recentOrders: { id: number }[] };
    return {
      ...row.detail,
      recentOrders: detail.recentOrders.map((o) => ({ ...o, code: orderCode(o.id) })),
    };
  }

  /** Sale tạo đơn cho khách của mình. */
  async createOrder(saleId: number, { customerId, ...dto }: CreateSaleOrderDto) {
    // Đơn sale tạo: khách trả khi nhận hàng hoặc chuyển khoản; ví / cổng online cần khách tự thao tác.
    if (!SALE_PAYMENT_METHODS.includes(dto.paymentMethod)) {
      throw new BadRequestException('Đơn do sale tạo chỉ hỗ trợ COD hoặc chuyển khoản (VietQR)');
    }
    await this.assertOwnCustomer(saleId, customerId);
    const result = await this.checkout.checkoutBySale(saleId, customerId, dto);
    return { ...result, order: { ...result.order, code: orderCode(result.order.id) } };
  }

  /** Danh mục để sale chọn khi tạo đơn: SKU đang bán, giá bán hiện hành, tồn kho. */
  async products({ keyword, page, limit }: SaleProductQueryDto) {
    const search = keyword?.trim();
    const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null;
    const [{ data, totalItems }] = await this.db.query<{ data: unknown[]; totalItems: string }[]>(
      `WITH matched AS (
         SELECT d.product_detail_id AS "variantId", d.name AS "variantName", d.barcode,
           p.product_id AS "productId", p.product_name AS "productName", p.image
         FROM product_details d
         JOIN products p ON p.product_id = d.product_id
         WHERE d.deleted_at IS NULL AND (p.status & 4) <> 0
           AND ($1::text IS NULL OR p.product_name ILIKE $1 OR d.name ILIKE $1 OR d.barcode ILIKE $1)
       ), page AS (
         SELECT * FROM matched ORDER BY "productName", "variantName", "variantId" LIMIT $2 OFFSET $3
       )
       SELECT (SELECT COUNT(*) FROM matched) AS "totalItems",
         COALESCE((SELECT json_agg(x ORDER BY x."productName", x."variantName", x."variantId") FROM (
           SELECT pg.*,
             (SELECT pr.price::float8 FROM product_detail_prices pr
               WHERE pr.product_detail_id = pg."variantId" AND pr.price_type IN ('promo', 'base')
                 AND (pr.start_at IS NULL OR pr.start_at <= now()) AND (pr.end_at IS NULL OR pr.end_at > now())
               ORDER BY (pr.price_type = 'promo') DESC, pr.start_at DESC NULLS LAST LIMIT 1) AS price,
             (SELECT pr.price::float8 FROM product_detail_prices pr
               WHERE pr.product_detail_id = pg."variantId" AND pr.price_type = 'base'
                 AND (pr.start_at IS NULL OR pr.start_at <= now()) AND (pr.end_at IS NULL OR pr.end_at > now())
               ORDER BY pr.start_at DESC NULLS LAST LIMIT 1) AS "basePrice",
             (SELECT COALESCE(SUM(i.stock_quantity), 0)::int FROM product_detail_inventory i
               WHERE i.product_detail_id = pg."variantId") AS stock
           FROM page pg
         ) x), '[]'::json) AS data`,
      [pattern, limit, (page - 1) * limit],
    );
    const total = Number(totalItems);
    return { data, meta: { totalItems: total, totalPages: Math.ceil(total / limit), page, limit } };
  }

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
          throw new ConflictException(
            'Khách này đã mua hàng trước đó, không thể nhận làm khách giới thiệu',
          );
        }
      }
      const customer: Customer =
        existing ??
        (await this.customers.findOrCreateByPhone(m, {
          phone,
          fullName: dto.fullName,
          email: dto.email,
          customerType: dto.taxInformation ? CustomerType.BUSINESS : dto.customerType,
          source: 'sale',
        }));
      const repo = m.getRepository(CustomerSale);
      const link = await repo.save(
        repo.create({ customerId: customer.id, saleId, createdBy: saleId, updatedBy: saleId }),
      );
      if (dto.address) await this.addresses.createIn(m, customer.id, dto.address, saleId);
      if (dto.taxInformation) {
        await this.taxInformation.createIn(m, customer.id, dto.taxInformation, saleId);
      }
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
        await repo.save(
          repo.create({ customerId, saleId, createdBy: adminId, updatedBy: adminId }),
        );
      }
      return { customerId, saleId };
    });
  }
}
