import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Banner } from './entities/banner.entity';
import { CreateBannerDto } from './dto/create-banner.dto';
import { UpdateBannerDto } from './dto/update-banner.dto';
import * as fs from 'fs/promises';
import * as path from 'path';
@Injectable()
export class BannerService {
    constructor(
        @InjectRepository(Banner)
        private repo: Repository<Banner>,
    ) { }

    create(dto: CreateBannerDto) {
        const banner = this.repo.create(dto);
        return this.repo.save(banner);
    }

    findAll() {
        return this.repo.find({
            order: { created_at: 'DESC' },
        });
    }

    async findOne(id: number) {
        const banner = await this.repo.findOne({ where: { id } });
        if (!banner) throw new NotFoundException('Banner not found');
        return banner;
    }
    async update(id: number, dto: UpdateBannerDto, file?: Express.Multer.File) {
        const banner = await this.repo.findOne({ where: { id } });

        if (!banner) {
            throw new NotFoundException('Banner not found');
        }

        // 1️⃣ Nếu bấm nút clear
        if (dto.clear) {

            if (banner.imageUrl?.startsWith('/uploads/slider')) {
                const oldPath = path.join(
                    process.cwd(),
                    'public',
                    'uploads',
                    'slider',
                    path.basename(banner.imageUrl)
                );

                try {
                    await fs.unlink(oldPath);
                } catch { }
            }

            banner.imageUrl = "";
            banner.content = "";
            banner.linkUrl = "";
        }

        // 2️⃣ Nếu upload ảnh mới
        if (file) {

            if (banner.imageUrl?.startsWith('/uploads/slider')) {
                const oldPath = path.join(
                    process.cwd(),
                    'public',
                    'uploads',
                    'slider',
                    path.basename(banner.imageUrl)
                );

                try {
                    await fs.unlink(oldPath);
                } catch { }
            }

            banner.imageUrl = `/uploads/slider/${file.filename}`;
        }

        Object.assign(banner, dto);

        return this.repo.save(banner);
    }
    async remove(id: number) {
        const banner = await this.findOne(id);
        return this.repo.remove(banner);
    }
    async findByIdRange(start: number, end: number) {
        return this.repo
            .createQueryBuilder('banner')
            .where('banner.id BETWEEN :start AND :end', { start, end })
            .andWhere('banner.isActive = :active', { active: true })
            .orderBy('banner.id', 'ASC')
            .getMany();
    }
    async findByIdRangeHome(start: number, end: number) {
        return this.repo
            .createQueryBuilder('banner')
            .where('banner.id BETWEEN :start AND :end', { start, end })
            .andWhere('banner.isActive = :active', { active: true })
            .andWhere('banner.content IS NOT NULL')
            .andWhere("TRIM(banner.content) <> ''")
            .orderBy('banner.id', 'ASC')
            .getMany();
    }
}
