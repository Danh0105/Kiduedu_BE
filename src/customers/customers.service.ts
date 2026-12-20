import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { orderCode } from 'src/common/document-number/document-rules';
import { maskName } from 'src/common/mask-name';
import { normalizeVnPhone } from 'src/common/normalize-vn-phone';
import { OrderStatus } from 'src/orders/order-status.enum';
import type { Order } from 'src/orders/entities/order.entity';
import { User } from 'src/users/entities/user.entity';
import { CustomerAddress } from 'src/customer-address/entities/customer-address.entity';
import { Customer, CustomerSource, CustomerType } from './entities/customer.entity';
import type { CustomersQueryDto } from './dto/customers-query.dto';

export interface CustomerSummary {
  customerId: number;
  userId: number | null;
  hasAccount: boolean;
  username: string | null;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  customerType: CustomerType;
  /** Từ thông tin xuất hoá đơn mặc định (tax_information). */
  companyName: string | null;
  taxId: string | null;
  emailVerified: boolean;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
  lastOrderAt: string | null;
}

interface CustomerDetail extends CustomerSummary {
  profileIndividual: { fullName: string; dateOfBirth: string | null } | null;
  profileBusiness: {
    companyName: string | null;
    taxId: string | null;
    email: string | null;
  } | null;
  taxInformation: {
    id: number;
    buyerType: string;
    name: string;
    taxCode: string | null;
    address: string | null;
    email: string | null;
    buyerName: string | null;
    isDefault: boolean;
  }[];
  addresses: {
    addressId: number;
    label: string | null;
    fullName: string;
    phoneNumber: string;
    street: string;
    ward: string;
    district: string;
    city: string;
    isDefault: boolean;
  }[];
  recentOrders: {
    id: number;
    orderId: number;
    status: string;
    paymentStatus: Order['paymentStatus'];
    totalAmount: number;
    createdAt: string;
  }[];
}

/** Thông tin khách nhận được lúc checkout / đăng ký. */
export interface CustomerInput {
  phone: string;
  fullName?: string | null;
  email?: string | null;
  customerType?: CustomerType;
  dateOfBirth?: string | null;
  source?: CustomerSource;
}

const CUSTOMER_COLUMNS = `
  c.id AS "customerId",
  c.user_id AS "userId",
  (c.user_id IS NOT NULL) AS "hasAccount",
  u.username,
  c.full_name AS "fullName",
  COALESCE(c.email, u.email) AS email,
  c.phone AS "phoneNumber",
  c.customer_type AS "customerType",
  ti.name AS "companyName",
  ti.tax_code AS "taxId",
  COALESCE(u.email_verified, false) AS "emailVerified",
  c.created_at AS "createdAt"
`;

const CUSTOMER_JOINS = `
  FROM customers c
  LEFT JOIN users u ON u.user_id = c.user_id
  LEFT JOIN tax_information ti ON ti.customer_id = c.id AND ti.is_default
`;

const ORDER_METRICS = `
  COUNT(*) AS "orderCount",
  COALESCE(SUM(o.total_amount) FILTER (WHERE o.status <> $1), 0) AS "totalSpent",
  MAX(o.order_date) AS "lastOrderAt"
`;

/** Email giả do FE cũ sinh cho khách không nhập email — không lưu. */
const isPlaceholderEmail = (email?: string | null) => !email || /@noemail\.local$/i.test(email);

const clean = (value?: string | null) => {
  const text = value?.trim();
  return text ? text : null;
};

@Injectable()
export class CustomersService {
  constructor(private readonly db: DataSource) {}

  /* ================= ADMIN ================= */

  async list({
    keyword,
    customerType,
    hasAccount,
    page,
    limit: requestedLimit,
  }: CustomersQueryDto) {
    const limit = Math.min(requestedLimit, 100);
    const search = keyword?.trim();
    const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null;

    const [{ data, totalItems: count }] = await this.db.query<
      { data: CustomerSummary[]; totalItems: string }[]
    >(
      `WITH matched AS (
        SELECT ${CUSTOMER_COLUMNS}
        ${CUSTOMER_JOINS}
        WHERE ($2::text IS NULL OR (
          c.full_name ILIKE $2 OR c.phone ILIKE $2 OR c.email ILIKE $2
          OR EXISTS (
            SELECT 1 FROM tax_information t
            WHERE t.customer_id = c.id AND (t.name ILIKE $2 OR t.tax_code ILIKE $2)
          )
          OR u.username ILIKE $2 OR u.email ILIKE $2
          OR EXISTS (
            SELECT 1 FROM customer_address a
            WHERE a.customer_id = c.id AND a.phone_number ILIKE $2
          )
        ))
        AND ($3::customers_customer_type_enum IS NULL OR c.customer_type = $3)
        AND ($4::boolean IS NULL OR (c.user_id IS NOT NULL) = $4)
      ), customer_page AS (
        SELECT * FROM matched
        ORDER BY "createdAt" DESC, "customerId" DESC
        LIMIT $5 OFFSET $6
      ), order_stats AS (
        SELECT o.customer_id, ${ORDER_METRICS}
        FROM orders o
        JOIN customer_page p ON p."customerId" = o.customer_id
        GROUP BY o.customer_id
      )
      SELECT (SELECT COUNT(*) FROM matched) AS "totalItems",
        COALESCE((
          SELECT json_agg(summary ORDER BY summary."createdAt" DESC, summary."customerId" DESC)
          FROM (
            SELECT p.*,
              COALESCE(s."orderCount", 0) AS "orderCount",
              COALESCE(s."totalSpent", 0) AS "totalSpent",
              s."lastOrderAt"
            FROM customer_page p
            LEFT JOIN order_stats s ON s.customer_id = p."customerId"
          ) summary
        ), '[]'::json) AS data`,
      [
        OrderStatus.Cancelled,
        pattern,
        customerType ?? null,
        hasAccount ?? null,
        limit,
        (page - 1) * limit,
      ],
    );

    const totalItems = Number(count);
    return { data, meta: { totalItems, totalPages: Math.ceil(totalItems / limit), page, limit } };
  }

  async findOne(id: number) {
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
      throw new NotFoundException('Khách hàng không tồn tại');
    }

    const [row] = await this.db.query<{ detail: CustomerDetail }[]>(
      `SELECT row_to_json(detail) AS detail
      FROM (
        SELECT ${CUSTOMER_COLUMNS}, stats.*,
          CASE WHEN c.customer_type = 'individual' THEN
            json_build_object('fullName', c.full_name, 'dateOfBirth', c.date_of_birth)
          END AS "profileIndividual",
          CASE WHEN c.customer_type = 'business' THEN
            json_build_object('companyName', ti.name, 'taxId', ti.tax_code, 'email', ti.email)
          END AS "profileBusiness",
          COALESCE((
            SELECT json_agg(json_build_object(
              'id', t.id, 'buyerType', t.buyer_type, 'name', t.name, 'taxCode', t.tax_code,
              'address', t.address, 'email', t.email, 'buyerName', t.buyer_name, 'isDefault', t.is_default
            ) ORDER BY t.is_default DESC, t.created_at DESC, t.id DESC)
            FROM tax_information t WHERE t.customer_id = c.id
          ), '[]'::json) AS "taxInformation",
          shipping.addresses,
          COALESCE((
            SELECT json_agg(recent ORDER BY recent."createdAt" DESC, recent.id DESC)
            FROM (
              SELECT o.id, o.id AS "orderId", o.status, o.payment_status AS "paymentStatus",
                o.total_amount AS "totalAmount", o.order_date AS "createdAt"
              FROM orders o
              WHERE o.customer_id = c.id
              ORDER BY o.order_date DESC, o.id DESC
              LIMIT 10
            ) recent
          ), '[]'::json) AS "recentOrders"
        ${CUSTOMER_JOINS}
        CROSS JOIN LATERAL (
          SELECT ${ORDER_METRICS} FROM orders o WHERE o.customer_id = c.id
        ) stats
        CROSS JOIN LATERAL (
          SELECT COALESCE(json_agg(
            json_build_object(
              'addressId', a.id, 'label', a.label, 'fullName', a.full_name, 'phoneNumber', a.phone_number,
              'street', a.street, 'ward', a.ward, 'district', a.district, 'city', a.city,
              'isDefault', a.is_default
            ) ORDER BY a.is_default DESC, a.created_at DESC, a.id DESC
          ), '[]'::json) AS addresses
          FROM customer_address a
          WHERE a.customer_id = c.id
        ) shipping
        WHERE c.id = $2
      ) detail`,
      [OrderStatus.Cancelled, id],
    );

    if (!row) throw new NotFoundException('Khách hàng không tồn tại');

    const { recentOrders, ...customer } = row.detail;
    return {
      ...customer,
      recentOrders: recentOrders.map((order) => ({ ...order, code: orderCode(order.orderId) })),
    };
  }

  /* ================= PUBLIC LOOKUP (checkout không đăng nhập) ================= */

  /**
   * Tra cứu theo SĐT để hỏi "Có phải bạn là …?". Chỉ trả dữ liệu đã che; SĐT đã có tài khoản thì
   * không trả địa chỉ (khách đăng nhập để dùng sổ địa chỉ).
   */
  async lookup(phone: string) {
    const customer = await this.db.getRepository(Customer).findOneBy({ phone });
    if (!customer) return { exists: false as const };

    const displayName = maskName(customer.fullName);
    if (customer.userId !== null) return { exists: true as const, hasAccount: true, displayName };

    const addresses = await this.db.getRepository(CustomerAddress).find({
      where: { customerId: customer.id },
      order: { isDefault: 'DESC', createdAt: 'DESC', id: 'DESC' },
    });
    return {
      exists: true as const,
      hasAccount: false,
      displayName,
      addresses: addresses.map((a) => ({
        id: a.id,
        label: a.label,
        recipientName: maskName(a.fullName),
        area: [a.ward, a.district, a.city].filter(Boolean).join(', '),
        isDefault: a.isDefault,
      })),
    };
  }

  /* ================= DOMAIN (dùng trong transaction của checkout / đăng ký) ================= */

  /** Khoá theo SĐT để hai đơn đồng thời cùng SĐT không tạo hai hồ sơ. */
  private async lockPhone(m: EntityManager, phone: string) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`customer-phone:${phone}`]);
  }

  requirePhone(input: unknown) {
    const phone = normalizeVnPhone(input);
    if (!phone) throw new BadRequestException('Số điện thoại không hợp lệ');
    return phone;
  }

  findByPhone(m: EntityManager, phone: string) {
    return m.getRepository(Customer).findOneBy({ phone });
  }

  /**
   * Tìm hồ sơ theo SĐT (đã chuẩn hoá), chưa có thì tạo. Hồ sơ có sẵn giữ tên cũ; chỉ bổ sung
   * email/ngày sinh còn trống; khách đặt với tư cách doanh nghiệp thì chuyển loại khách sang business.
   * Thông tin xuất hoá đơn lưu ở tax_information (TaxInformationService).
   */
  async findOrCreateByPhone(m: EntityManager, input: CustomerInput): Promise<Customer> {
    const repo = m.getRepository(Customer);
    await this.lockPhone(m, input.phone);
    const email = isPlaceholderEmail(input.email) ? null : clean(input.email)!.toLowerCase();
    const business = input.customerType === CustomerType.BUSINESS;
    const existing = await repo.findOneBy({ phone: input.phone });

    if (!existing) {
      return repo.save(
        repo.create({
          phone: input.phone,
          fullName: clean(input.fullName) ?? input.phone,
          email,
          customerType: input.customerType ?? CustomerType.INDIVIDUAL,
          dateOfBirth: clean(input.dateOfBirth),
          source: input.source ?? 'guest',
          userId: null,
        }),
      );
    }

    const patch: Partial<Customer> = {};
    if (!existing.email && email) patch.email = email;
    if (!existing.dateOfBirth && clean(input.dateOfBirth))
      patch.dateOfBirth = clean(input.dateOfBirth);
    if (business && existing.customerType !== CustomerType.BUSINESS) {
      patch.customerType = CustomerType.BUSINESS;
    }
    return Object.keys(patch).length ? repo.save(repo.merge(existing, patch)) : existing;
  }

  /**
   * Hồ sơ của một tài khoản. Chưa có thì: gắn vào hồ sơ vãng lai cùng SĐT (gộp), hoặc tạo mới.
   */
  async forUser(m: EntityManager, userId: number): Promise<Customer> {
    const repo = m.getRepository(Customer);
    const own = await repo.findOneBy({ userId });
    if (own) return own;

    const user = await m.getRepository(User).findOne({
      where: { user_id: userId },
      select: { user_id: true, username: true, email: true, phoneNumber: true },
      loadEagerRelations: false,
    });
    if (!user) throw new NotFoundException('Tài khoản khách hàng không tồn tại');
    return this.attachAccount(m, {
      userId,
      phone: normalizeVnPhone(user.phoneNumber ?? ''),
      fullName: user.username,
      email: user.email,
    });
  }

  /**
   * Gắn tài khoản vào hồ sơ khách: hồ sơ vãng lai cùng SĐT được nhận về tài khoản (gộp lịch sử đơn
   * và sổ địa chỉ); không có thì tạo hồ sơ mới.
   */
  async attachAccount(
    m: EntityManager,
    input: { userId: number; phone: string | null; fullName: string; email?: string | null },
  ): Promise<Customer> {
    const repo = m.getRepository(Customer);
    const email = isPlaceholderEmail(input.email) ? null : clean(input.email)!.toLowerCase();

    if (input.phone) {
      await this.lockPhone(m, input.phone);
      const byPhone = await repo.findOneBy({ phone: input.phone });
      if (byPhone) {
        if (byPhone.userId !== null && byPhone.userId !== input.userId) {
          throw new ConflictException('Số điện thoại đã thuộc tài khoản khác');
        }
        return repo.save(
          repo.merge(byPhone, {
            userId: input.userId,
            email: byPhone.email ?? email,
            updatedBy: input.userId,
          }),
        );
      }
    }

    return repo.save(
      repo.create({
        userId: input.userId,
        phone: input.phone,
        fullName: clean(input.fullName) ?? input.phone ?? 'Khách hàng',
        email,
        customerType: CustomerType.INDIVIDUAL,
        source: 'account',
        createdBy: input.userId,
        updatedBy: input.userId,
      }),
    );
  }

  /** Hồ sơ vãng lai (chưa có tài khoản) có SĐT này. */
  async findGuestByPhone(m: EntityManager, phone: string) {
    return m.getRepository(Customer).findOneBy({ phone, userId: IsNull() });
  }
}
