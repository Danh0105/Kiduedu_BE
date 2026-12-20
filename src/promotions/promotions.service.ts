import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Promotion } from './entities/promotion.entity';
import { PromotionBannerService } from './promotion-banner.service';
import { computeDiscount, PROMOTION_TYPES, PromotionLine, PromotionType } from './promotion-rules';
import { basename, join } from 'path';
import * as fs from 'fs';
import { loadAncestorIds, subtreeIdsSql } from 'src/categories/category-tree';
import type { PromotionWriteDto } from './dto/promotion.dto';

/** Bảng đích của ref_id theo type (để kiểm tra tồn tại + lấy tên hiển thị). */
const REF_TABLES: Record<
  Exclude<PromotionType, 'ORDER'>,
  { table: string; id: string; name: string }
> = {
  PRODUCT_DETAIL: { table: 'product_details', id: 'product_detail_id', name: 'name' },
  PRODUCT: { table: 'products', id: 'product_id', name: 'product_name' },
  CATEGORY: { table: 'categories', id: 'category_id', name: 'category_name' },
};

export interface PromotionItemInput {
  variantId: number;
  quantity: number;
  pricePerUnit: number;
}

/** Dòng hàng từ client (apply-voucher): có thể thiếu / null; dòng không hợp lệ bị bỏ qua. */
export type PromotionItemLike = { [K in keyof PromotionItemInput]?: number | null };

/** Khuyến mãi đang chạy cho trang chủ (findPromotionProducts). */
export interface HomePromotionRow {
  promotion_id: number;
  name: string;
  type: PromotionType;
  ref_id: number | null;
  discount_type: 'percentage' | 'fixed_amount';
  discount_value: string;
  products: {
    productId: number;
    productName: string;
    imageUrl: string | null;
    finalPrice: number | null;
    basePrice: number | null;
  }[];
}

/** Dòng trả về cho trang admin (findAll). */
interface PromotionListRow {
  id: number;
  name: string;
  description: string | null;
  type: PromotionType;
  refId: number | null;
  code: string | null;
  discountType: 'percentage' | 'fixed_amount';
  discountValue: string;
  startDate: Date;
  endDate: Date;
  quantity: number | null;
  usedCount: number;
  minOrderValue: string | null;
  isActive: boolean;
  refName: string | null;
  banners: { bannerId: number; imageUrl: string }[];
}

@Injectable()
export class PromotionsService {
  constructor(
    @InjectRepository(Promotion)
    private readonly promotionRepo: Repository<Promotion>,
    private readonly bannerService: PromotionBannerService,
  ) {}

  /* ================= GHI ================= */

  /** Chuẩn hoá + kiểm tra dữ liệu ghi; patch = chỉ các trường gửi lên khi sửa. */
  private async clean(body: PromotionWriteDto, current?: Promotion): Promise<Partial<Promotion>> {
    const data: Partial<Promotion> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.description !== undefined) data.description = body.description;
    if (body.discountType !== undefined) data.discountType = body.discountType;
    if (body.isActive !== undefined) data.isActive = body.isActive;
    if (body.discountValue !== undefined) data.discountValue = Number(body.discountValue);
    if (body.minOrderValue !== undefined)
      data.minOrderValue = body.minOrderValue === null ? null : Number(body.minOrderValue);
    if (body.quantity !== undefined)
      data.quantity = body.quantity === null ? null : Number(body.quantity);
    if (body.startDate !== undefined) data.startDate = new Date(body.startDate);
    if (body.endDate !== undefined) data.endDate = new Date(body.endDate);
    if (body.type !== undefined) data.type = String(body.type).toUpperCase() as PromotionType;
    if (body.refId !== undefined) data.refId = body.refId === null ? null : Number(body.refId);
    if (body.code !== undefined)
      data.code =
        String(body.code ?? '')
          .trim()
          .toUpperCase() || null;

    const merged = { ...current, ...data } as Promotion;
    if (!merged.name?.trim()) throw new BadRequestException('Hãy nhập tên khuyến mãi');
    if (!['percentage', 'fixed_amount'].includes(merged.discountType))
      throw new BadRequestException('discountType phải là percentage hoặc fixed_amount');
    const value = Number(merged.discountValue);
    if (!(value > 0) || (merged.discountType === 'percentage' && value > 100))
      throw new BadRequestException('Giá trị giảm không hợp lệ (phần trăm: trên 0 đến 100)');
    const start = new Date(merged.startDate);
    const end = new Date(merged.endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start)
      throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
    if (merged.quantity != null && (!Number.isInteger(merged.quantity) || merged.quantity < 0))
      throw new BadRequestException('Số lượng phải là số nguyên từ 0 trở lên');
    if (merged.minOrderValue != null && !(Number(merged.minOrderValue) >= 0))
      throw new BadRequestException('Giá trị đơn tối thiểu không hợp lệ');

    const type = merged.type ?? 'ORDER';
    if (!(PROMOTION_TYPES as readonly string[]).includes(type))
      throw new BadRequestException(`type phải là ${PROMOTION_TYPES.join(', ')}`);
    data.type = type;
    if (type === 'ORDER') {
      data.refId = null;
    } else {
      const refId = Number(merged.refId);
      if (!Number.isInteger(refId) || refId < 1)
        throw new BadRequestException('Hãy chọn đối tượng áp dụng (ref_id)');
      const ref = REF_TABLES[type];
      const extra = type === 'PRODUCT_DETAIL' ? ' AND deleted_at IS NULL' : '';
      const [row]: unknown[] = await this.promotionRepo.query(
        `SELECT 1 FROM ${ref.table} WHERE ${ref.id} = $1${extra}`,
        [refId],
      );
      if (!row) throw new BadRequestException(`Không tìm thấy ${type} #${refId}`);
      data.refId = refId;
    }

    if (data.code) {
      const existed = await this.promotionRepo.findOne({ where: { code: data.code } });
      if (existed && existed.id !== current?.id)
        throw new ConflictException('Mã voucher đã tồn tại');
    }
    return data;
  }

  async create(body: PromotionWriteDto) {
    const data = await this.clean(body);
    return this.promotionRepo.save(this.promotionRepo.create({ ...data, usedCount: 0 }));
  }

  async update(id: number, body: PromotionWriteDto) {
    if (!body || Object.values(body).every((value) => value === undefined))
      throw new BadRequestException('No fields to update');
    const promo = await this.findOne(id);
    Object.assign(promo, await this.clean(body, promo));
    return this.promotionRepo.save(promo);
  }

  async remove(id: number): Promise<void> {
    const oldBanners = await this.bannerService.getByPromotion(id);

    for (const oldBanner of oldBanners) {
      if (oldBanner.imageUrl) {
        const filename = basename(oldBanner.imageUrl);

        const absolutePath = join(
          process.cwd(),
          'public',
          'uploads',
          'promotion-banners',
          filename,
        );

        try {
          await fs.promises.unlink(absolutePath);
          console.log('Đã xoá file:', filename);
        } catch {
          console.log('Không xoá được file (có thể không tồn tại):', absolutePath);
        }
      }
    }
    const promo = await this.findOne(id);
    await this.promotionRepo.remove(promo);
  }

  /* ================= ĐỌC ================= */

  /** Danh sách cho admin, kèm tên đối tượng áp dụng (refName). */
  async findAll(isActive?: boolean) {
    const rows: PromotionListRow[] = await this.promotionRepo.query(
      `SELECT p.promotion_id AS id, p.name, p.description, p.type, p.ref_id AS "refId", p.code,
              p.discount_type AS "discountType", p.discount_value AS "discountValue",
              p.start_date AS "startDate", p.end_date AS "endDate", p.quantity, p.used_count AS "usedCount",
              p.min_order_value AS "minOrderValue", p.is_active AS "isActive",
              CASE p.type
                WHEN 'PRODUCT_DETAIL' THEN (SELECT pr.product_name || ' — ' || d.name FROM product_details d
                                              JOIN products pr ON pr.product_id = d.product_id
                                             WHERE d.product_detail_id = p.ref_id)
                WHEN 'PRODUCT' THEN (SELECT product_name FROM products WHERE product_id = p.ref_id)
                WHEN 'CATEGORY' THEN (SELECT category_name FROM categories WHERE category_id = p.ref_id)
              END AS "refName",
              COALESCE((SELECT json_agg(json_build_object('bannerId', b.banner_id, 'imageUrl', b.image_url))
                          FROM promotion_banners b WHERE b.promotion_id = p.promotion_id), '[]') AS banners
         FROM promotions p
        WHERE ($1::boolean IS NULL OR p.is_active = $1)
        ORDER BY p.start_date DESC, p.promotion_id DESC`,
      [isActive ?? null],
    );
    return rows.map((r) => ({
      ...r,
      discountValue: Number(r.discountValue),
      minOrderValue: r.minOrderValue == null ? null : Number(r.minOrderValue),
    }));
  }

  async findOne(id: number): Promise<Promotion> {
    const promo = await this.promotionRepo.findOne({ where: { id } });
    if (!promo) throw new NotFoundException('Promotion not found');
    return promo;
  }

  /** Trang chủ: khuyến mãi đang chạy (không phải voucher cả đơn) kèm sản phẩm được áp dụng. */
  async findPromotionProducts(): Promise<HomePromotionRow[]> {
    return this.promotionRepo.query(`
      SELECT p.promotion_id, p.name, p.type, p.ref_id, p.discount_type, p.discount_value,
             COALESCE(json_agg(json_build_object(
               'productId', pr.product_id,
               'productName', pr.product_name,
               'imageUrl', COALESCE(pr.image, (SELECT im.url FROM images im
                                                 WHERE im.ref_table = 'products' AND im.ref_id = pr.product_id AND im.status = 'USE'
                                                 ORDER BY im.id LIMIT 1)),
               'finalPrice', price.final_price,
               'basePrice', price.base_price
             ) ORDER BY pr.product_id) FILTER (WHERE pr.product_id IS NOT NULL), '[]') AS products
        FROM promotions p
        LEFT JOIN LATERAL (
          SELECT x.* FROM products x
           WHERE (p.type = 'PRODUCT' AND x.product_id = p.ref_id)
              OR (p.type = 'PRODUCT_DETAIL' AND x.product_id = (SELECT d.product_id FROM product_details d WHERE d.product_detail_id = p.ref_id))
              OR (p.type = 'CATEGORY' AND x.category_id IN (${subtreeIdsSql('p.ref_id')}))
           ORDER BY x.product_id DESC
           LIMIT 12
        ) pr ON true
        LEFT JOIN LATERAL (
          SELECT MIN(COALESCE(promo.price, base.price)) AS final_price,
                 CASE WHEN MIN(COALESCE(promo.price, base.price)) = MIN(base.price) THEN NULL ELSE MIN(base.price) END AS base_price
            FROM product_details v
            LEFT JOIN product_detail_prices promo
              ON promo.product_detail_id = v.product_detail_id AND promo.price_type = 'promo'
             AND promo.start_at <= NOW() AND (promo.end_at IS NULL OR promo.end_at > NOW())
            LEFT JOIN product_detail_prices base
              ON base.product_detail_id = v.product_detail_id AND base.price_type = 'base'
           WHERE v.product_id = pr.product_id AND v.deleted_at IS NULL
             AND (p.type <> 'PRODUCT_DETAIL' OR v.product_detail_id = p.ref_id)
        ) price ON true
       WHERE p.is_active = true AND p.type <> 'ORDER'
         AND NOW() BETWEEN p.start_date AND p.end_date
       GROUP BY p.promotion_id
       ORDER BY p.start_date DESC
    `);
  }

  /* ================= ÁP DỤNG ================= */

  /** Dòng hàng (SKU) → kèm product_id, category_id để so với ref_id. */
  async linesOf(items: PromotionItemLike[], manager?: EntityManager): Promise<PromotionLine[]> {
    const ids = [...new Set(items.map((i) => Number(i.variantId)).filter(Number.isInteger))];
    if (!ids.length) return [];
    const db = manager ?? this.promotionRepo.manager;
    const rows: { product_detail_id: number; product_id: number; category_id: number | null }[] =
      await db.query(
        `SELECT d.product_detail_id, d.product_id, p.category_id
         FROM product_details d JOIN products p ON p.product_id = d.product_id
        WHERE d.product_detail_id = ANY($1)`,
        [ids],
      );
    const ancestors = await loadAncestorIds(
      db,
      rows.map((r) => Number(r.category_id)),
    );
    const byId = new Map(rows.map((r) => [Number(r.product_detail_id), r]));
    return items.flatMap((item) => {
      const r = byId.get(Number(item.variantId));
      return r
        ? [
            {
              productDetailId: Number(r.product_detail_id),
              productId: Number(r.product_id),
              categoryId: r.category_id == null ? null : Number(r.category_id),
              categoryIds:
                r.category_id == null
                  ? []
                  : (ancestors.get(Number(r.category_id)) ?? [Number(r.category_id)]),
              amount: Number(item.pricePerUnit) * Number(item.quantity),
            },
          ]
        : [];
    });
  }

  /** Tính giảm giá; lỗi nghiệp vụ → 400. */
  evaluate(promo: Promotion, lines: PromotionLine[]) {
    try {
      return computeDiscount(promo, lines);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }

  /**
   * Khách nhập mã ở checkout. items (SKU, số lượng, đơn giá) để tính đúng phần được giảm;
   * thiếu items thì chỉ dùng được voucher cả đơn (ORDER) với orderTotal.
   */
  async applyVoucher(code: string, orderTotal: number, items?: PromotionItemLike[]) {
    const voucher = await this.promotionRepo.findOne({
      where: { code: code.trim().toUpperCase() },
    });
    if (!voucher) throw new BadRequestException('Voucher không tồn tại');
    const lines = items?.length
      ? await this.linesOf(items)
      : voucher.type === 'ORDER'
        ? [{ productDetailId: 0, productId: 0, categoryId: null, amount: Number(orderTotal) }]
        : [];
    if (!lines.length)
      throw new BadRequestException('Voucher này cần danh sách sản phẩm trong đơn');
    return { ...voucher, ...this.evaluate(voucher, lines) };
  }
}
