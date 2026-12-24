import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { subtreeIdsSql } from 'src/categories/category-tree';
import { Brand } from './entities/brand.entity';
import type { ListBrandsQueryDto, UpdateBrandDto } from './dto/brand.dto';

export interface BrandRow {
  id: number;
  name: string;
  status: number;
  productCount: number;
}

@Injectable()
export class BrandsService {
  constructor(@InjectRepository(Brand) private readonly repo: Repository<Brand>) {}

  /** productCount: số sản phẩm đang hiển thị (cờ 4), trong danh mục nếu có category_id. */
  list({ category_id, status = '1' }: ListBrandsQueryDto): Promise<BrandRow[]> {
    return this.repo.query(
      `SELECT b.id, b.name, b.status, count(p.product_id)::int AS "productCount"
         FROM brands b
         LEFT JOIN products p ON p.brand_id = b.id AND (p.status & 4) <> 0
          AND ($1::int[] IS NULL OR p.category_id IN (${subtreeIdsSql('ANY($1::int[])')}))
        WHERE $2::smallint IS NULL OR b.status = $2::smallint
        GROUP BY b.id
        ORDER BY lower(b.name)`,
      [category_id ?? null, status === 'all' ? null : Number(status)],
    );
  }

  private async assertNameFree(name: string, exceptId = 0) {
    const [dup]: { name: string }[] = await this.repo.query(
      'SELECT name FROM brands WHERE lower(name) = lower($1) AND id <> $2',
      [name, exceptId],
    );
    if (dup) throw new ConflictException(`Thương hiệu "${dup.name}" đã tồn tại`);
  }

  async create(name: string, actor: number | null) {
    await this.assertNameFree(name);
    return this.repo.save(this.repo.create({ name, createdBy: actor, updatedBy: actor }));
  }

  async update(id: number, body: UpdateBrandDto, actor: number | null) {
    const brand = await this.repo.findOneBy({ id });
    if (!brand) throw new NotFoundException('Không tìm thấy thương hiệu');
    if (body.name !== undefined) {
      await this.assertNameFree(body.name, id);
      brand.name = body.name;
    }
    if (body.status !== undefined) brand.status = body.status;
    brand.updatedBy = actor;
    return this.repo.save(brand);
  }

  /** Còn sản phẩm (kể cả đang ẩn) → 409, để không mất thương hiệu của sản phẩm. */
  async remove(id: number) {
    const [{ count }]: { count: number }[] = await this.repo.query(
      'SELECT count(*)::int AS count FROM products WHERE brand_id = $1',
      [id],
    );
    if (count)
      throw new ConflictException(
        `Thương hiệu đang gắn với ${count} sản phẩm — hãy ẩn thay vì xoá`,
      );
    const { affected } = await this.repo.delete(id);
    if (!affected) throw new NotFoundException('Không tìm thấy thương hiệu');
    return { success: true };
  }
}
