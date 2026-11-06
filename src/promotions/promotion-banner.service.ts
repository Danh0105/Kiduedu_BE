import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { PromotionBanner } from './entities/promotion-banner.entity';
import { CreatePromotionBannerDto } from './dto/create-promotion-banner.dto';
import { UpdatePromotionBannerDto } from './dto/update-promotion-banner.dto';
import * as fs from 'fs';
import { join } from 'path';
@Injectable()
export class PromotionBannerService {
  constructor(
    @InjectRepository(PromotionBanner)
    private readonly bannerRepository: Repository<PromotionBanner>,
  ) { }

  /* ================= CREATE ================= */

  async create(
    dto: CreatePromotionBannerDto,
  ): Promise<PromotionBanner> {
    const banner = this.bannerRepository.create(dto);
    return this.bannerRepository.save(banner);
  }

  /* ================= FIND ALL ================= */


  /* ================= FIND ONE ================= */

  async findOne(id: number): Promise<PromotionBanner> {
    const banner = await this.bannerRepository.findOne({
      where: { bannerId: id },
      relations: ['promotion'],
    });

    if (!banner) {
      throw new NotFoundException('Banner not found');
    }

    return banner;
  }

  /* ================= UPDATE ================= */

  async update(
    id: number,
    dto: UpdatePromotionBannerDto,
  ): Promise<PromotionBanner> {
    const banner = await this.findOne(id);

    Object.assign(banner, dto);

    return this.bannerRepository.save(banner);
  }

  /* ================= DELETE ================= */

  async remove(id: number): Promise<void> {
    const banner = await this.findOne(id);
    await this.bannerRepository.remove(banner);
  }



  /* ================= GET BY PROMOTION ================= */

  async getByPromotion(
    promotionId: number,
  ): Promise<PromotionBanner[]> {
    return this.bannerRepository.find({
      where: { promotionId },

    });
  }

  async replaceBanner(
    promotionId: number,
    newImageUrl: string,
  ) {
    const oldBanners =
      await this.getByPromotion(promotionId);

    if (oldBanners.length > 0) {
      const oldBanner = oldBanners[0];

      // Xoá file cũ
      const oldPath = join(
        process.cwd(),
        oldBanner.imageUrl.replace('/', ''),
      );

      if (fs.existsSync(oldPath)) {
        await fs.promises.unlink(oldPath);
      }

      // Update DB
      return this.update(oldBanner.bannerId, {
        imageUrl: newImageUrl,
      });
    }

    // Nếu chưa có thì create mới
    return this.create({
      promotionId,
      imageUrl: newImageUrl
    });
  }
  async deleteBannerFile(imageUrl: string) {
    if (!imageUrl) return;

    // Lấy tên file từ URL
    const filename = imageUrl.split('/').pop();

    if (!filename) return;

    // Tạo đường dẫn tuyệt đối
    const filePath = join(
      process.cwd(),
      'uploads',
      'promotion-banners',
      filename,
    );

    console.log('Deleting file at:', filePath);

    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
      console.log('File deleted successfully');
    } else {
      console.log('File not found');
    }
  }
}
