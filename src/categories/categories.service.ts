import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { Category } from './entities/category.entity';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { ReorderCategoriesDto } from './dto/reorder-categories.dto';
import { buildTree, createsCycle } from './category-tree';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    private readonly ds: DataSource,
  ) {}

  /** Danh sách phẳng (kèm parent/children như trước để FE cũ chạy), xếp theo thứ tự rồi tên. */
  async findAll(): Promise<Category[]> {
    return this.categoryRepo.find({
      relations: { parent: true, children: true },
      order: {
        sortOrder: 'ASC',
        categoryName: 'ASC',
        children: { sortOrder: 'ASC', categoryName: 'ASC' },
      },
    });
  }

  /** Cây lồng nhau: [{ categoryId, categoryName, parentCategoryId, sortOrder, productCount, children: [...] }]. */
  async findTree() {
    const rows: {
      categoryId: number;
      categoryName: string;
      description: string | null;
      parentCategoryId: number | null;
      sortOrder: number;
      productCount: number;
    }[] = await this.ds.query(
      `SELECT c.category_id AS "categoryId", c.category_name AS "categoryName", c.description,
              c.parent_category_id AS "parentCategoryId", c.sort_order AS "sortOrder",
              (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.category_id) AS "productCount"
         FROM categories c`,
    );
    return buildTree(rows);
  }

  async findOne(id: number): Promise<Category> {
    const category = await this.categoryRepo.findOne({
      where: { categoryId: id },
      relations: { parent: true, children: true },
      order: { children: { sortOrder: 'ASC', categoryName: 'ASC' } },
    });
    if (!category) throw new NotFoundException(`Danh mục ${id} không tồn tại`);
    return category;
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    return this.ds.transaction(async (m) => {
      const parentId = dto.parentCategoryId ?? null;
      if (parentId != null) await this.assertExists(m, parentId, 'Danh mục cha');
      const saved = await m.save(
        m.create(Category, {
          categoryName: this.cleanName(dto.categoryName),
          description: dto.description?.trim() || null,
          parentCategoryId: parentId,
          sortOrder: dto.sortOrder ?? (await this.nextSortOrder(m, parentId)),
        }),
      );
      return m.findOneOrFail(Category, {
        where: { categoryId: saved.categoryId },
        relations: { parent: true },
      });
    });
  }

  /** Sửa tên/mô tả, chuyển cha (chặn vòng lặp), đổi thứ tự. */
  async update(id: number, dto: UpdateCategoryDto): Promise<Category> {
    await this.ds.transaction(async (m) => {
      const category = await m.findOne(Category, {
        where: { categoryId: id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!category) throw new NotFoundException(`Danh mục ${id} không tồn tại`);

      if (dto.categoryName !== undefined) category.categoryName = this.cleanName(dto.categoryName);
      if (dto.description !== undefined) category.description = dto.description?.trim() || null;

      const moving =
        dto.parentCategoryId !== undefined &&
        (dto.parentCategoryId ?? null) !== category.parentCategoryId;
      if (moving) {
        const parentId = dto.parentCategoryId ?? null;
        if (parentId != null) {
          await this.assertExists(m, parentId, 'Danh mục cha');
          if (createsCycle(await this.parentMap(m), id, parentId))
            throw new BadRequestException(
              'Không thể chuyển danh mục vào chính nó hoặc danh mục con của nó',
            );
        }
        category.parentCategoryId = parentId;
        if (dto.sortOrder === undefined) category.sortOrder = await this.nextSortOrder(m, parentId);
      }
      if (dto.sortOrder !== undefined) category.sortOrder = dto.sortOrder;
      await m.update(
        Category,
        { categoryId: id },
        {
          categoryName: category.categoryName,
          description: category.description,
          parentCategoryId: category.parentCategoryId,
          sortOrder: category.sortOrder,
        },
      );
    });
    return this.findOne(id);
  }

  /** Đặt lại thứ tự các danh mục cùng cha theo đúng orderedIds (phải đủ và đúng các con của cha đó). */
  async reorder(dto: ReorderCategoriesDto) {
    const parentId = dto.parentCategoryId ?? null;
    await this.ds.transaction(async (m) => {
      if (parentId != null) await this.assertExists(m, parentId, 'Danh mục cha');
      const siblings = await m.find(Category, {
        where: { parentCategoryId: parentId ?? IsNull() },
        select: { categoryId: true },
      });
      const expected = new Set(siblings.map((s) => s.categoryId));
      const given = new Set(dto.orderedIds);
      if (given.size !== dto.orderedIds.length)
        throw new BadRequestException('Danh sách thứ tự có id trùng');
      if (given.size !== expected.size || [...given].some((id) => !expected.has(id)))
        throw new BadRequestException('Danh sách thứ tự phải gồm đúng các danh mục cùng cha');
      for (const [index, categoryId] of dto.orderedIds.entries())
        await m.update(Category, { categoryId }, { sortOrder: index });
    });
    return this.findTree();
  }

  /** Chỉ xoá được danh mục không còn danh mục con và không còn sản phẩm. */
  async remove(id: number): Promise<{ success: true }> {
    await this.ds.transaction(async (m) => {
      const category = await m.findOne(Category, {
        where: { categoryId: id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!category) throw new NotFoundException(`Danh mục ${id} không tồn tại`);
      const [{ children, products, promotions }] = await m.query(
        `SELECT (SELECT COUNT(*)::int FROM categories WHERE parent_category_id = $1) AS children,
                (SELECT COUNT(*)::int FROM products WHERE category_id = $1) AS products,
                (SELECT COUNT(*)::int FROM promotions WHERE type = 'CATEGORY' AND ref_id = $1) AS promotions`,
        [id],
      );
      const reasons = [
        children && `${children} danh mục con`,
        products && `${products} sản phẩm`,
        promotions && `${promotions} khuyến mãi`,
      ].filter(Boolean);
      if (reasons.length)
        throw new ConflictException({
          statusCode: 409,
          code: 'CATEGORY_IN_USE',
          message: `Không xoá được: danh mục còn ${reasons.join(', ')}. Hãy chuyển hoặc xoá chúng trước.`,
          children,
          products,
          promotions,
        });
      await m.delete(Category, { categoryId: id });
    });
    return { success: true };
  }

  // ------------------------------------------------------------ helpers
  private cleanName(name: string) {
    const s = String(name ?? '').trim();
    if (!s) throw new BadRequestException('Tên danh mục là bắt buộc');
    return s;
  }

  private async assertExists(m: EntityManager, id: number, label: string) {
    if (!(await m.exists(Category, { where: { categoryId: id } })))
      throw new NotFoundException(`${label} ${id} không tồn tại`);
  }

  private async parentMap(m: EntityManager) {
    const rows: { id: number; parent: number | null }[] = await m.query(
      'SELECT category_id AS id, parent_category_id AS parent FROM categories',
    );
    return new Map(rows.map((r) => [Number(r.id), r.parent == null ? null : Number(r.parent)]));
  }

  private async nextSortOrder(m: EntityManager, parentId: number | null) {
    const [row] = await m.query(
      'SELECT COALESCE(MAX(sort_order) + 1, 0)::int AS next FROM categories WHERE parent_category_id IS NOT DISTINCT FROM $1',
      [parentId],
    );
    return Number(row?.next ?? 0);
  }
}
