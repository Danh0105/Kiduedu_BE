import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Promotion } from './entities/promotion.entity';
import { PromotionApplicability } from './entities/promotion-applicability.entity';
import { PromotionBannerService } from './promotion-banner.service';
import { basename, join } from 'path';
import * as fs from 'fs';
@Injectable()
export class PromotionsService {
  constructor(
    @InjectRepository(Promotion)
    private readonly promotionRepo: Repository<Promotion>,

    @InjectRepository(PromotionApplicability)
    private readonly applicabilityRepo: Repository<PromotionApplicability>,

    private readonly bannerService: PromotionBannerService,
  ) {}

  /* ================= PROMOTION ================= */

  async create(data: Partial<Promotion>): Promise<Promotion> {
    const promo = this.promotionRepo.create(data);
    return this.promotionRepo.save(promo);
  }

  async findAll(isActive?: boolean): Promise<Promotion[]> {
    const where: any = {};

    if (typeof isActive === 'boolean') {
      where.isActive = isActive;
    }

    return this.promotionRepo.find({
      where,
      relations: {
        applicability: { product: { images: true, variants: { prices: true } } },
        banners: true,
      },
      order: { startDate: 'DESC' },
    });
  }

  async findPromotionProducts() {
    const result = await this.promotionRepo.query(`
    SELECT 
      p.promotion_id,
      p.name,
      COALESCE(
        json_agg(
          json_build_object(
            'productId', pr.product_id,
            'productName', pr.product_name,
            'imageUrl', img.image_url,
            'finalPrice', price.final_price,
            'basePrice', price.base_price
          )
        ) FILTER (WHERE pr.product_id IS NOT NULL),
        '[]'
      ) AS products

    FROM promotions p

    LEFT JOIN promotion_applicability pa 
      ON pa.promotion_id = p.promotion_id

    LEFT JOIN products pr 
      ON pr.product_id = pa.product_id

    LEFT JOIN LATERAL (
      SELECT COALESCE(
        pr.image,
        (SELECT im.url FROM images im
          WHERE im.ref_table = 'products' AND im.ref_id = pr.product_id AND im.status = 'USE'
          ORDER BY im.id ASC LIMIT 1)
      ) AS image_url
    ) img ON true

    /* ===== LẤY 1 GIÁ TỐT NHẤT CHO PRODUCT ===== */

    LEFT JOIN LATERAL (
      SELECT 
       MIN(COALESCE(promo.price, base.price)) AS final_price,
        CASE 
          WHEN MIN(COALESCE(promo.price, base.price)) = MIN(base.price)
          THEN NULL
          ELSE MIN(base.price)
        END AS base_price
      FROM product_details v

      LEFT JOIN product_detail_prices promo
        ON promo.product_detail_id = v.product_detail_id
        AND promo.price_type = 'promo'
        AND NOW() BETWEEN promo.start_at AND promo.end_at

      LEFT JOIN product_detail_prices base
        ON base.product_detail_id = v.product_detail_id
        AND base.price_type = 'base'

      WHERE v.product_id = pr.product_id
    ) price ON true

    WHERE p.is_active = true
    AND NOW() BETWEEN p.start_date AND p.end_date

    GROUP BY p.promotion_id
    ORDER BY p.start_date DESC
  `);

    return result;
  }
  async findOne(id: number): Promise<Promotion> {
    const promo = await this.promotionRepo.findOne({
      where: { id },
      relations: { applicability: true },
    });
    if (!promo) throw new NotFoundException('Promotion not found');
    return promo;
  }

  async update(id: number, data: Partial<Promotion>): Promise<Promotion> {
    if (!data || Object.keys(data).length === 0) {
      throw new BadRequestException('No fields to update');
    }

    const promo = await this.findOne(id);
    Object.assign(promo, data);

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
        } catch (error) {
          console.log('Không xoá được file (có thể không tồn tại):', absolutePath);
        }
      }
    }
    const promo = await this.findOne(id);
    await this.promotionRepo.remove(promo);
  }

  /* ================= APPLICABILITY ================= */

  async getApplicability(promotionId: number) {
    await this.findOne(promotionId);

    return this.applicabilityRepo.find({
      where: { promotion: { id: promotionId } },
      relations: { product: true, category: true },
    });
  }

  async addApplicability(promotionId: number, productId?: number, categoryId?: number) {
    if (!!productId === !!categoryId) {
      throw new BadRequestException('Chỉ được chọn product hoặc category');
    }

    await this.findOne(promotionId);

    const where: any = {
      promotion: { id: promotionId },
    };

    if (productId) {
      where.product = { productId: productId };
    }

    if (categoryId) {
      where.category = { categoryId: categoryId };
    }

    const existed = await this.applicabilityRepo.findOne({ where });

    if (existed) {
      throw new ConflictException('Phạm vi đã tồn tại');
    }

    const applicability = this.applicabilityRepo.create({
      promotion: { id: promotionId },
      product: productId ? { productId: productId } : null,
      category: categoryId ? { categoryId: categoryId } : null,
    } as Partial<PromotionApplicability>);

    return this.applicabilityRepo.save(applicability);
  }

  async removeApplicability(promotionId: number, applicabilityId: number) {
    const applicability = await this.applicabilityRepo.findOne({
      where: {
        id: applicabilityId,
        promotion: { id: promotionId },
      },
    });

    if (!applicability) {
      throw new NotFoundException('Applicability not found');
    }

    await this.applicabilityRepo.remove(applicability);
  }

  async findAllVouchers() {
    return this.promotionRepo.find({
      where: { isVoucher: true },
      order: { startDate: 'DESC' },
    });
  }

  async getVoucherByCode(code: string) {
    return this.promotionRepo.findOne({
      where: { code, isVoucher: true },
    });
  }

  async createVoucher(data: Partial<Promotion>) {
    const { id, code, usageLimit } = data;

    if (!id) {
      throw new BadRequestException('Thiếu promotionId');
    }

    if (!code) {
      throw new BadRequestException('Voucher phải có mã');
    }

    // 1️⃣ Kiểm tra promotion tồn tại
    const promotion = await this.promotionRepo.findOne({
      where: { id },
    });

    if (!promotion) {
      throw new NotFoundException('Promotion không tồn tại');
    }

    // 2️⃣ Kiểm tra code trùng
    const existedCode = await this.promotionRepo.findOne({
      where: { code },
    });

    if (existedCode) {
      throw new ConflictException('Mã voucher đã tồn tại');
    }

    // 3️⃣ Update promotion → thành voucher
    promotion.code = code;
    promotion.isVoucher = true;
    promotion.usageLimit = usageLimit ?? null;
    promotion.usedCount = 0;

    return this.promotionRepo.save(promotion);
  }

  async applyVoucher(code: string, orderTotal: number) {
    const voucher = await this.promotionRepo.findOne({
      where: {
        code,
        isVoucher: true,
        isActive: true,
      },
    });

    if (!voucher) {
      throw new BadRequestException('Voucher không tồn tại');
    }

    const now = new Date();
    if (now < voucher.startDate || now > voucher.endDate) {
      throw new BadRequestException('Voucher đã hết hạn');
    }

    if (voucher.usageLimit && voucher.usedCount >= voucher.usageLimit) {
      throw new BadRequestException('Voucher đã hết lượt sử dụng');
    }

    if (voucher.minOrderValue && orderTotal < voucher.minOrderValue) {
      throw new BadRequestException(
        `Đơn hàng tối thiểu ${voucher.minOrderValue.toLocaleString()}₫`,
      );
    }

    return voucher;
  }
}
