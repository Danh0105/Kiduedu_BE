import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ProductUnit, UNIT_DIMENSIONS, UnitDimension } from './product-unit.entity';

export interface UnitInput {
  code?: string;
  name?: string;
  dimension?: string;
  allowsFraction?: boolean;
  description?: string | null;
  status?: number;
}

@Injectable()
export class ProductUnitsService {
  constructor(
    @InjectRepository(ProductUnit) private readonly units: Repository<ProductUnit>,
    private readonly ds: DataSource,
  ) {}

  list() {
    return this.units.find({ order: { name: 'ASC' } });
  }

  async findOne(id: number) {
    const u = await this.units.findOne({ where: { unitId: id } });
    if (!u) throw new NotFoundException('Không tìm thấy đơn vị tính');
    return u;
  }

  private dimension(v: unknown): UnitDimension {
    const d = String(v ?? 'COUNT').toUpperCase();
    if (!(UNIT_DIMENSIONS as readonly string[]).includes(d))
      throw new BadRequestException(`dimension phải là ${UNIT_DIMENSIONS.join('/')}`);
    return d as UnitDimension;
  }

  private async used(id: number) {
    const [r] = await this.ds.query(
      'SELECT EXISTS (SELECT 1 FROM product_details WHERE unit_id = $1) AS used',
      [id],
    );
    return Boolean(r?.used);
  }

  async create(input: UnitInput) {
    const code = String(input.code ?? '')
      .trim()
      .toLowerCase();
    const name = String(input.name ?? '').trim();
    if (!/^[a-z0-9_.-]{1,32}$/.test(code))
      throw new BadRequestException('code: 1–32 ký tự a-z, 0-9, _ . -');
    if (!name) throw new BadRequestException('Tên đơn vị là bắt buộc');
    if (await this.units.exists({ where: { code } }))
      throw new ConflictException('Mã đơn vị đã tồn tại');
    return this.units.save(
      this.units.create({
        code,
        name: name.slice(0, 100),
        dimension: this.dimension(input.dimension),
        allowsFraction: Boolean(input.allowsFraction),
        description: input.description ?? null,
        status: 1,
      }),
    );
  }

  /** code/dimension/allowsFraction là cấu hình item trên Platform → khoá khi đơn vị đã được dùng. */
  async update(id: number, input: UnitInput) {
    const u = await this.findOne(id);
    const used = await this.used(id);
    if (input.code !== undefined && input.code !== u.code) {
      if (used) throw new ConflictException('Đơn vị đã được dùng, không đổi được mã');
      const code = String(input.code).trim().toLowerCase();
      if (!/^[a-z0-9_.-]{1,32}$/.test(code))
        throw new BadRequestException('code: 1–32 ký tự a-z, 0-9, _ . -');
      u.code = code;
    }
    if (input.dimension !== undefined) {
      const d = this.dimension(input.dimension);
      if (used && d !== u.dimension)
        throw new ConflictException('Đơn vị đã được dùng, không đổi được loại');
      u.dimension = d;
    }
    if (input.allowsFraction !== undefined && Boolean(input.allowsFraction) !== u.allowsFraction) {
      if (used) throw new ConflictException('Đơn vị đã được dùng, không đổi được cho phép số lẻ');
      u.allowsFraction = Boolean(input.allowsFraction);
    }
    if (input.name !== undefined) u.name = String(input.name).trim().slice(0, 100) || u.name;
    if (input.description !== undefined) u.description = input.description ?? null;
    if (input.status !== undefined) u.status = Number(input.status) === 0 ? 0 : 1;
    return this.units.save(u);
  }

  async remove(id: number) {
    await this.findOne(id);
    if (await this.used(id))
      throw new ConflictException('Đơn vị đang được dùng, chỉ có thể ngừng dùng (status=0)');
    await this.units.delete({ unitId: id });
    return { success: true };
  }
}
