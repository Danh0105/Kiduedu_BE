import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CustomersService } from 'src/customers/customers.service';

/** Bit Hiển thị trong products.status (cùng quy ước ProductService). */
const VISIBLE = 4;

/** Xem lại cùng sản phẩm trong khoảng này không cộng thêm lượt (tránh F5 liên tục). */
export const VIEW_DEDUP_MINUTES = 30;
export const VIEWED_LIST_MAX = 50;

export interface ViewedProduct {
  productId: number;
  productName: string;
  slug: string | null;
  imageUrl: string | null;
  status: number;
  basePrice: number | null;
  finalPrice: number | null;
  viewCount: number;
  firstViewedAt: Date;
  lastViewedAt: Date;
}

export const clampLimit = (raw: unknown, fallback = 12) => {
  const n = Number(raw);
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (!Number.isInteger(n) || n < 1) throw new BadRequestException('limit không hợp lệ');
  return Math.min(n, VIEWED_LIST_MAX);
};

/** Giá đang bán = min(giá gốc, giá khuyến mãi) đang hiệu lực. */
export function finalPrice(base: unknown, promo: unknown): number | null {
  const list = [base, promo]
    .filter((v) => v != null)
    .map(Number)
    .filter(Number.isFinite);
  return list.length ? Math.min(...list) : null;
}

@Injectable()
export class CustomerProductsService {
  constructor(
    private readonly ds: DataSource,
    private readonly customers: CustomersService,
  ) {}

  /** Ghi một lượt xem của tài khoản khách. Trả về số lần xem hiện tại. */
  async recordView(userId: number, productId: number) {
    if (!Number.isInteger(productId) || productId < 1)
      throw new BadRequestException('productId không hợp lệ');
    return this.ds.transaction(async (m) => {
      const [product]: { product_id: number }[] = await m.query(
        'SELECT product_id FROM products WHERE product_id = $1 AND (status & $2) <> 0',
        [productId, VISIBLE],
      );
      if (!product) throw new NotFoundException('Không tìm thấy sản phẩm');
      const customer = await this.customers.forUser(m, userId);
      await m.query(
        `INSERT INTO customer_product (customer_id, product_id) VALUES ($1, $2)
         ON CONFLICT (customer_id, product_id) DO UPDATE
           SET view_count = customer_product.view_count + 1, last_viewed_at = now()
         WHERE customer_product.last_viewed_at < now() - make_interval(mins => $3)`,
        [customer.id, productId, VIEW_DEDUP_MINUTES],
      );
      const [row]: { view_count: number; last_viewed_at: Date }[] = await m.query(
        'SELECT view_count, last_viewed_at FROM customer_product WHERE customer_id = $1 AND product_id = $2',
        [customer.id, productId],
      );
      return { recorded: true, viewCount: row.view_count, lastViewedAt: row.last_viewed_at };
    });
  }

  /** Sản phẩm khách đã xem, mới xem gần nhất trước. onlyVisible: ẩn sản phẩm đã tắt hiển thị. */
  async list(customerId: number, limit: number, onlyVisible: boolean): Promise<ViewedProduct[]> {
    const rows: {
      product_id: number;
      product_name: string;
      slug: string | null;
      image: string | null;
      status: number;
      base_price: string | null;
      promo_price: string | null;
      view_count: number;
      first_viewed_at: Date;
      last_viewed_at: Date;
    }[] = await this.ds.query(
      `SELECT p.product_id, p.product_name, p.slug, p.image, p.status,
              cp.view_count, cp.first_viewed_at, cp.last_viewed_at,
              pr.base_price, pr.promo_price
         FROM customer_product cp JOIN products p ON p.product_id = cp.product_id
         LEFT JOIN LATERAL (
           SELECT min(dp.price) FILTER (WHERE dp.price_type = 'base') AS base_price,
                  min(dp.price) FILTER (WHERE dp.price_type = 'promo') AS promo_price
             FROM product_details d
             JOIN product_detail_prices dp ON dp.product_detail_id = d.product_detail_id
            WHERE d.product_id = p.product_id AND d.deleted_at IS NULL
              AND dp.start_at <= now() AND (dp.end_at IS NULL OR dp.end_at > now())
         ) pr ON true
        WHERE cp.customer_id = $1 AND (NOT $3::boolean OR (p.status & $4) <> 0)
        ORDER BY cp.last_viewed_at DESC
        LIMIT $2`,
      [customerId, limit, onlyVisible, VISIBLE],
    );
    return rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      slug: r.slug,
      imageUrl: r.image,
      status: Number(r.status),
      basePrice: r.base_price == null ? null : Number(r.base_price),
      finalPrice: finalPrice(r.base_price, r.promo_price),
      viewCount: Number(r.view_count),
      firstViewedAt: r.first_viewed_at,
      lastViewedAt: r.last_viewed_at,
    }));
  }

  /** Danh sách của chính tài khoản đang đăng nhập (chưa có hồ sơ khách → rỗng). */
  async listForUser(userId: number, limit: number) {
    const [c]: { id: number }[] = await this.ds.query(
      'SELECT id FROM customers WHERE user_id = $1',
      [userId],
    );
    return c ? this.list(c.id, limit, true) : [];
  }
}
