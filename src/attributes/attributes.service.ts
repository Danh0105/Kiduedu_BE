import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import {
  ATTRIBUTE_DATA_TYPES,
  Attribute,
  AttributeDataType,
} from 'src/products/entities/attribute.entity';
import { AttributeOption } from 'src/products/entities/attribute-option.entity';
import { ProductDetailAttributeValue } from 'src/product-details/entities/product-detail-attribute-value.entity';
import type { AttributeInputDto, OptionInputDto } from './dto/attribute-input.dto';

const CODE_RE = /^[a-z][a-z0-9_]{0,63}$/;
const SELECT_TYPES: AttributeDataType[] = ['SELECT', 'MULTI_SELECT'];

export type AttributeInput = AttributeInputDto;
export type OptionInput = OptionInputDto;
/** Mã từ chuỗi bất kỳ: "Màu sắc" → "mau_sac". */
export function toCode(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'a_$1')
    .slice(0, 64);
}

@Injectable()
export class AttributesService {
  constructor(
    @InjectRepository(Attribute) private readonly attrs: Repository<Attribute>,
    @InjectRepository(AttributeOption) private readonly options: Repository<AttributeOption>,
    private readonly ds: DataSource,
  ) {}

  list(q: { q?: string; status?: number } = {}) {
    const qb = this.attrs
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.options', 'o')
      .orderBy('a.name', 'ASC')
      .addOrderBy('o.sortOrder', 'ASC')
      .addOrderBy('o.optionId', 'ASC');
    if (q.q) qb.andWhere('(a.name ILIKE :q OR a.code ILIKE :q)', { q: `%${q.q}%` });
    if (q.status !== undefined) qb.andWhere('a.status = :s', { s: Number(q.status) });
    return qb.getMany();
  }

  async findOne(id: number) {
    const a = await this.attrs.findOne({
      where: { attributeId: id },
      relations: { options: true },
      order: { options: { sortOrder: 'ASC', optionId: 'ASC' } },
    });
    if (!a) throw new NotFoundException('Không tìm thấy thuộc tính');
    return a;
  }

  private dataType(v: string | undefined): AttributeDataType {
    const t = String(v ?? 'TEXT').toUpperCase();
    if (!(ATTRIBUTE_DATA_TYPES as readonly string[]).includes(t))
      throw new BadRequestException(`dataType phải là ${ATTRIBUTE_DATA_TYPES.join('/')}`);
    return t as AttributeDataType;
  }

  private async valueCount(attributeId: number, optionIds?: number[]) {
    return this.ds.getRepository(ProductDetailAttributeValue).count({
      where: { attributeId, ...(optionIds ? { optionId: In(optionIds) } : {}) },
    });
  }

  async create(input: AttributeInput) {
    const name = String(input.name ?? '').trim();
    if (!name) throw new BadRequestException('Tên thuộc tính là bắt buộc');
    const code = input.code ? String(input.code).trim() : toCode(name);
    if (!CODE_RE.test(code))
      throw new BadRequestException('code chỉ gồm a-z, 0-9, _ và bắt đầu bằng chữ');
    const dataType = this.dataType(input.dataType);
    if (await this.attrs.exists({ where: [{ code }, { name }] }))
      throw new ConflictException('Mã hoặc tên thuộc tính đã tồn tại');
    return this.ds.transaction(async (m) => {
      const a = await m.save(
        m.create(Attribute, {
          code,
          name,
          dataType,
          unit: input.unit?.trim() || null,
          description: input.description ?? null,
          status: 1,
        }),
      );
      if (input.options?.length) {
        if (!SELECT_TYPES.includes(dataType))
          throw new BadRequestException('Chỉ thuộc tính kiểu chọn mới có danh sách giá trị');
        for (const [i, o] of input.options.entries())
          await m.save(m.create(AttributeOption, this.optionFields(a.attributeId, o, i)));
      }
      return m.findOne(Attribute, {
        where: { attributeId: a.attributeId },
        relations: { options: true },
      });
    });
  }

  async update(id: number, input: AttributeInput) {
    const a = await this.findOne(id);
    if (input.code !== undefined && input.code !== a.code)
      throw new BadRequestException('Không đổi được code của thuộc tính');
    if (input.name !== undefined) {
      const name = String(input.name).trim();
      if (!name) throw new BadRequestException('Tên thuộc tính là bắt buộc');
      a.name = name;
    }
    if (input.dataType !== undefined) {
      const t = this.dataType(input.dataType);
      if (t !== a.dataType && (await this.valueCount(id)) > 0)
        throw new ConflictException('Thuộc tính đã có giá trị, không đổi được kiểu dữ liệu');
      a.dataType = t;
    }
    if (input.unit !== undefined) a.unit = input.unit?.trim() || null;
    if (input.description !== undefined) a.description = input.description ?? null;
    if (input.status !== undefined) a.status = Number(input.status) === 0 ? 0 : 1;
    await this.attrs.save(a);
    return this.findOne(id);
  }

  /** Xoá khi chưa được dùng; đã dùng → 409 (hãy ngừng dùng bằng status=0). */
  async remove(id: number) {
    await this.findOne(id);
    if ((await this.valueCount(id)) > 0)
      throw new ConflictException(
        'Thuộc tính đã được dùng cho sản phẩm, chỉ có thể ngừng dùng (status=0)',
      );
    await this.attrs.delete({ attributeId: id });
    return { success: true };
  }

  // ------------------------------------------------------------ options
  private optionFields(attributeId: number, o: OptionInput, index = 0) {
    const label = String(o.label ?? o.value ?? '').trim();
    if (!label) throw new BadRequestException('Nhãn giá trị là bắt buộc');
    const value = o.value ? String(o.value).trim() : toCode(label);
    if (!value) throw new BadRequestException('Giá trị không hợp lệ');
    if (o.colorHex && !/^#[0-9a-fA-F]{3,8}$/.test(o.colorHex))
      throw new BadRequestException('colorHex không hợp lệ');
    return {
      attributeId,
      value: value.slice(0, 100),
      label: label.slice(0, 100),
      colorHex: o.colorHex ?? null,
      sortOrder: Number.isInteger(o.sortOrder) ? Number(o.sortOrder) : index,
      status: o.status === 0 ? 0 : 1,
    };
  }

  async addOption(attributeId: number, o: OptionInput) {
    const a = await this.findOne(attributeId);
    if (!SELECT_TYPES.includes(a.dataType))
      throw new BadRequestException('Chỉ thuộc tính kiểu chọn mới có danh sách giá trị');
    const fields = this.optionFields(attributeId, o, a.options?.length ?? 0);
    if (await this.options.exists({ where: { attributeId, value: fields.value } }))
      throw new ConflictException('Giá trị đã tồn tại trong thuộc tính');
    return this.options.save(this.options.create(fields));
  }

  async updateOption(attributeId: number, optionId: number, o: OptionInput) {
    const opt = await this.options.findOne({ where: { attributeId, optionId } });
    if (!opt) throw new NotFoundException('Không tìm thấy giá trị');
    if (
      o.value !== undefined &&
      o.value !== opt.value &&
      (await this.valueCount(attributeId, [optionId])) > 0
    )
      throw new ConflictException('Giá trị đã được dùng, không đổi được mã (chỉ đổi nhãn)');
    if (o.value !== undefined) opt.value = String(o.value).trim().slice(0, 100);
    if (o.label !== undefined) opt.label = String(o.label).trim().slice(0, 100);
    if (o.colorHex !== undefined) opt.colorHex = o.colorHex || null;
    if (o.sortOrder !== undefined) opt.sortOrder = Number(o.sortOrder) || 0;
    if (o.status !== undefined) opt.status = Number(o.status) === 0 ? 0 : 1;
    return this.options.save(opt);
  }

  async removeOption(attributeId: number, optionId: number) {
    const opt = await this.options.findOne({ where: { attributeId, optionId } });
    if (!opt) throw new NotFoundException('Không tìm thấy giá trị');
    if ((await this.valueCount(attributeId, [optionId])) > 0)
      throw new ConflictException(
        'Giá trị đang được sản phẩm dùng, chỉ có thể ngừng dùng (status=0)',
      );
    await this.options.delete({ optionId });
    return { success: true };
  }
}
