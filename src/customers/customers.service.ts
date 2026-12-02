import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { orderCode } from 'src/common/document-number/document-rules';
import { OrderStatus } from 'src/orders/order-status.enum';
import type { CustomerType } from 'src/users/entities/user.entity';
import type { Order } from 'src/orders/entities/order.entity';
import type { CustomersQueryDto } from './customers-query.dto';

export interface CustomerSummary {
  userId: number;
  username: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  customerType: CustomerType;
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
  profileBusiness: { companyName: string; taxId: string; email: string } | null;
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
    orderId: number;
    status: string;
    paymentStatus: Order['paymentStatus'];
    totalAmount: number;
    createdAt: string;
  }[];
}

const CUSTOMER_COLUMNS = `
  u.user_id AS "userId",
  u.username,
  COALESCE(CASE WHEN trim(i.full_name) <> '' THEN i.full_name END, NULLIF(d.full_name, ''), u.username) AS "fullName",
  u.email,
  u.customer_type AS "customerType",
  b.company_name AS "companyName",
  b.tax_id AS "taxId",
  u.email_verified AS "emailVerified",
  u.created_at AS "createdAt"
`;

const CUSTOMER_JOINS = `
  FROM users u
  JOIN roles r ON r.id = u.role_id AND r.name = 'CUSTOMER'
  LEFT JOIN user_profile_individual i ON i.user_id = u.user_id
  LEFT JOIN user_profile_business b ON b.user_id = u.user_id
  LEFT JOIN customer_address d ON d.user_id = u.user_id AND d.is_default
`;

const ORDER_METRICS = `
  COUNT(*) AS "orderCount",
  COALESCE(SUM(o.total_amount) FILTER (WHERE o.status <> $1), 0) AS "totalSpent",
  MAX(o.order_date) AS "lastOrderAt"
`;

@Injectable()
export class CustomersService {
  constructor(private readonly db: DataSource) {}

  async list({ keyword, customerType, page, limit: requestedLimit }: CustomersQueryDto) {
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
          u.username ILIKE $2 OR u.email ILIKE $2 OR i.full_name ILIKE $2
          OR b.company_name ILIKE $2 OR b.email ILIKE $2
          OR (NULLIF(trim(i.full_name), '') IS NULL AND d.full_name ILIKE $2)
          OR d.phone_number ILIKE $2
          OR EXISTS (
            SELECT 1 FROM addresses a
            WHERE a."userUserId" = u.user_id AND a.phone_number ILIKE $2
          )
        ))
        AND ($3::users_customer_type_enum IS NULL OR u.customer_type = $3)
      ), customer_page AS (
        SELECT * FROM matched
        ORDER BY "createdAt" DESC, "userId" DESC
        LIMIT $4 OFFSET $5
      ), order_stats AS (
        SELECT o.user_id, ${ORDER_METRICS}
        FROM orders o
        JOIN customer_page p ON p."userId" = o.user_id
        GROUP BY o.user_id
      )
      SELECT (SELECT COUNT(*) FROM matched) AS "totalItems",
        COALESCE((
          SELECT json_agg(summary ORDER BY summary."createdAt" DESC, summary."userId" DESC)
          FROM (
            SELECT p.*, COALESCE(d.phone_number, (
              SELECT a.phone_number FROM addresses a
              WHERE a."userUserId" = p."userId"
              ORDER BY a.is_default DESC, a.address_id DESC
              LIMIT 1
            )) AS "phoneNumber",
            COALESCE(s."orderCount", 0) AS "orderCount",
            COALESCE(s."totalSpent", 0) AS "totalSpent",
            s."lastOrderAt"
            FROM customer_page p
            LEFT JOIN order_stats s ON s.user_id = p."userId"
            LEFT JOIN customer_address d ON d.user_id = p."userId" AND d.is_default
          ) summary
        ), '[]'::json) AS data`,
      [OrderStatus.Cancelled, pattern, customerType ?? null, limit, (page - 1) * limit],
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
          CASE WHEN i.user_id IS NOT NULL THEN
            json_build_object('fullName', i.full_name, 'dateOfBirth', i.date_of_birth)
          END AS "profileIndividual",
          CASE WHEN b.user_id IS NOT NULL THEN
            json_build_object('companyName', b.company_name, 'taxId', b.tax_id, 'email', b.email)
          END AS "profileBusiness",
          shipping.addresses -> 0 ->> 'phoneNumber' AS "phoneNumber",
          shipping.addresses,
          COALESCE((
            SELECT json_agg(recent ORDER BY recent."createdAt" DESC, recent."orderId" DESC)
            FROM (
              SELECT o.order_id AS "orderId", o.status, o.payment_status AS "paymentStatus",
                o.total_amount AS "totalAmount", o.order_date AS "createdAt"
              FROM orders o
              WHERE o.user_id = u.user_id
              ORDER BY o.order_date DESC, o.order_id DESC
              LIMIT 10
            ) recent
          ), '[]'::json) AS "recentOrders"
        ${CUSTOMER_JOINS}
        CROSS JOIN LATERAL (
          SELECT ${ORDER_METRICS} FROM orders o WHERE o.user_id = u.user_id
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
          WHERE a.user_id = u.user_id
        ) shipping
        WHERE u.user_id = $2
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
}
