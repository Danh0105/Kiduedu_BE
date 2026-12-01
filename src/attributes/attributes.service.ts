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
import { CategoryAttribute } from 'src/products/entities/category-attribute.entity';
import { ProductDetailAttributeValue } from 'src/product-details/entities/product-detail-attribute-value.entity';

const CODE_RE = /^[a-z][a-z0-9_]{0,63}$/;
const SELECT_TYPES: AttributeDataType[] = ['SELECT', 'MULTI_SELECT'];

export interface AttributeInput {
  code?: string;
  name?: string;
  dataType?: string;
  unit?: string | null;
  description?: string | null;
  status?: number;
  options?: OptionInput[];
}
export interface OptionInput {
  value?: string;
  label?: string;
  colorHex?: string | null;
  sortOrder?: number;
  status?: number;
}
export interface CategoryAttributeInput {
  attributeId?: number;
  code?: string;
  isVariantAxis?: boolean;
  isRequired?: boolean;
  isFilterable?: boolean;
  sortOrder?: number;
  groupName?: string | null;
}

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

  private dataType(v: unknown): AttributeDataType {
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
      if (t !== 'SELECT') {
        const axis = await this.ds
          .getRepository(CategoryAttribute)
          .count({ where: { attribute_id: id, isVariantAxis: true } });
        if (axis)
          throw new ConflictException('Thuộc tính đang là trục biến thể, phải giữ kiểu SELECT');
      }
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

  // ------------------------------------------------------------ category ↔ attributes
  async categoryAttributes(categoryId: number) {
    return this.ds.getRepository(CategoryAttribute).find({
      where: { category_id: categoryId },
      relations: { attribute: { options: true } },
      order: { sortOrder: 'ASC', attribute_id: 'ASC' },
    });
  }

  /** Thay toàn bộ danh sách thuộc tính của danh mục. */
  async setCategoryAttributes(categoryId: number, items: CategoryAttributeInput[]) {
    if (!Array.isArray(items)) throw new BadRequestException('Danh sách thuộc tính phải là mảng');
    return this.ds.transaction(async (m) => {
      const [cat] = await m.query('SELECT category_id FROM categories WHERE category_id = $1', [
        categoryId,
      ]);
      if (!cat) throw new NotFoundException('Không tìm thấy danh mục');
      const rows: CategoryAttribute[] = [];
      const seen = new Set<number>();
      for (const [i, it] of items.entries()) {
        const a = await m.findOne(Attribute, {
          where: it.attributeId
            ? { attributeId: Number(it.attributeId) }
            : { code: String(it.code ?? '') },
        });
        if (!a)
          throw new BadRequestException(`Thuộc tính ${it.attributeId ?? it.code} không tồn tại`);
        if (seen.has(a.attributeId))
          throw new BadRequestException(`Thuộc tính ${a.name} bị gửi trùng`);
        seen.add(a.attributeId);
        if (it.isVariantAxis && a.dataType !== 'SELECT')
          throw new BadRequestException(`${a.name}: trục biến thể phải là thuộc tính kiểu SELECT`);
        rows.push(
          m.create(CategoryAttribute, {
            category_id: categoryId,
            attribute_id: a.attributeId,
            isVariantAxis: Boolean(it.isVariantAxis),
            isRequired: Boolean(it.isRequired || it.isVariantAxis),
            isFilterable: Boolean(it.isFilterable),
            sortOrder: Number.isInteger(it.sortOrder) ? Number(it.sortOrder) : i,
            groupName: it.groupName?.trim() || null,
          }),
        );
      }
      // Bỏ một thuộc tính khỏi danh mục: giá trị cũ của SKU vẫn giữ (chỉ không còn bắt buộc/hiển thị theo danh mục).
      await m.delete(CategoryAttribute, { category_id: categoryId });
      if (rows.length) await m.save(rows);
      return m.find(CategoryAttribute, {
        where: { category_id: categoryId },
        relations: { attribute: { options: true } },
        order: { sortOrder: 'ASC' },
      });
    });
  }
}
