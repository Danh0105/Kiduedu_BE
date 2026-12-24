import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { attachSellPrices } from 'src/product-details/sell-price';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, DeepPartial, EntityManager, Raw, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { addImages, deleteImages, loadImages } from '../images/images';
import { ProductDetail } from '../product-details/entities/product-detail.entity';
import { ProductDetailsService } from '../product-details/product-details.service';
import { AuthUser, actorId, assertOwnerOrAdmin } from '../common/auth/ownership';
import { UploadService } from '../upload/upload.service';
import slugify from 'slugify';
import { sellPricesOnly } from 'src/product-details/price-types';
import { loadProductTags, parseTagNames, setProductTags } from '../tags/product-tags';
import { subtreeIdsSql } from 'src/categories/category-tree';
import type { ImageManifestItemDto, ProductBodyDto } from './dto/product-body.dto';

/** Dòng raw SQL của searchSkus. */
interface SkuSearchRow {
  product_detail_id: number;
  product_id: number;
  name: string;
  barcode: string | null;
  tracking_type: string;
  product_name: string;
  image: string | null;
  unit_name: string | null;
  inventory: { warehouseId: number; stockQuantity: number }[];
}
interface ProductOwnerRow {
  product_id?: number;
  created_by: number | null;
  status?: number;
}

/** Sản phẩm bắt buộc thuộc một danh mục. */
const CATEGORY_REQUIRED = 'Sản phẩm phải thuộc một danh mục';
async function assertCategory(m: EntityManager, categoryId: number | null | undefined) {
  const [row]: unknown[] = await m.query('SELECT 1 FROM categories WHERE category_id = $1', [
    categoryId,
  ]);
  if (!row) throw new BadRequestException('Danh mục không tồn tại');
}

async function assertBrand(m: EntityManager, brandId: number) {
  const [row]: unknown[] = await m.query('SELECT 1 FROM brands WHERE id = $1', [brandId]);
  if (!row) throw new BadRequestException('Thương hiệu không tồn tại');
}

/** ref_table của ảnh sản phẩm trong bảng images. */
const PRODUCT_IMAGE_TABLE = 'products';

const ProductStatus = {
  New: 1,
  Featured: 2,
  Visible: 4,
};

interface ProductFilters {
  categoryId?: number | number[];
  brandIds?: number[];
  min_price?: number;
  max_price?: number;
  minPrice?: number;
  maxPrice?: number;
  featured?: boolean;
  newArrival?: boolean;
  discount?: boolean;
  sort?: string;
  q?: string;
  status?: number;
  createdBy?: number;
  fromDate?: string;
  toDate?: string;
  stockStatus?: 'in' | 'out';
  /** Lọc theo thuộc tính EAV: { color: 'red,blue' } (so khớp option.value hoặc giá trị chữ). */
  attr?: Record<string, string | string[]>;
}
@Injectable()
export class ProductService {
  constructor(
    @InjectRepository(Product) private readonly repo: Repository<Product>,
    private readonly ds: DataSource,
    private readonly uploads: UploadService,
    private readonly details: ProductDetailsService,
  ) {}
  private pagination(page = 1, limit = 20) {
    page = Number(page);
    limit = Number(limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new BadRequestException('Invalid pagination');
    return { page, limit };
  }
  /** Gắn ảnh (bảng images, ref_id = product_id) và tag Highlight vào sản phẩm; ảnh đầu = ảnh chính. */
  private async attachImages(products: Product[]) {
    const ids = products.map((p) => p.productId);
    const [map, tags] = await Promise.all([
      loadImages(this.ds.manager, PRODUCT_IMAGE_TABLE, ids),
      loadProductTags(this.ds.manager, ids),
    ]);
    for (const p of products) {
      p.tags = tags.get(p.productId) ?? [];
      const list = map.get(p.productId) ?? [];
      const avatar = p.image ?? list[0]?.imageUrl;
      p.images = list.map((img) => ({ ...img, isPrimary: img.imageUrl === avatar }));
    }
  }
  private async list(page = 1, limit = 20, filters: ProductFilters = {}, publicOnly = false) {
    ({ page, limit } = this.pagination(page, limit));
    const qb = this.repo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.category', 'category')
      .leftJoin('p.brand', 'brand')
      .addSelect(['brand.id', 'brand.name'])
      .leftJoinAndSelect('p.variants', 'variant', 'variant.deletedAt IS NULL')
      .leftJoinAndSelect('variant.prices', 'prices', "prices.priceType <> 'cost'")
      .leftJoinAndSelect('variant.inventory', 'inventory');
    if (publicOnly) qb.andWhere('(p.status & :visible) <> 0', { visible: ProductStatus.Visible });
    if (filters.status !== undefined) qb.andWhere('p.status = :status', { status: filters.status });
    if (filters.categoryId)
      // Lọc theo danh mục lấy cả các danh mục con cháu.
      qb.andWhere(`p.categoryId IN (${subtreeIdsSql('ANY(:categoryIds)')})`, {
        categoryIds: [filters.categoryId].flat(),
      });
    if (filters.brandIds?.length)
      qb.andWhere('p.brandId IN (:...brandIds)', { brandIds: filters.brandIds });
    if (filters.q) qb.andWhere('p.productName ILIKE :q', { q: `%${filters.q}%` });
    if (filters.createdBy)
      qb.andWhere('p.createdBy = :createdBy', { createdBy: filters.createdBy });
    if (filters.fromDate) qb.andWhere('p.createdAt >= :from', { from: filters.fromDate });
    if (filters.toDate)
      qb.andWhere("p.createdAt < CAST(:to AS date) + INTERVAL '1 day'", { to: filters.toDate });
    const min = filters.min_price ?? filters.minPrice,
      max = filters.max_price ?? filters.maxPrice;
    const activePrices =
      'prices.startAt <= CURRENT_TIMESTAMP AND (prices.endAt IS NULL OR prices.endAt > CURRENT_TIMESTAMP)';
    if (min !== undefined || max !== undefined) {
      qb.andWhere(activePrices);
      if (min !== undefined) qb.andWhere('prices.price >= :min', { min });
      if (max !== undefined) qb.andWhere('prices.price <= :max', { max });
      if (filters.discount) qb.andWhere("prices.priceType = 'promo'");
    } else if (filters.discount) {
      qb.andWhere(`EXISTS (
        SELECT 1 FROM product_details pv
        JOIN product_detail_prices promo ON promo.product_detail_id = pv.product_detail_id
        WHERE pv.product_id = p.product_id AND promo.price_type = 'promo'
          AND promo.start_at <= CURRENT_TIMESTAMP
          AND (promo.end_at IS NULL OR promo.end_at > CURRENT_TIMESTAMP)
      )`);
    }
    if (filters.attr && typeof filters.attr === 'object') {
      let n = 0;
      for (const [code, raw] of Object.entries(filters.attr)) {
        const values = (Array.isArray(raw) ? raw : String(raw).split(','))
          .map((v) => String(v).trim())
          .filter(Boolean);
        if (!values.length) continue;
        n++;
        qb.andWhere(
          `EXISTS (
            SELECT 1 FROM product_details fd
            JOIN product_detail_attribute_values fv ON fv.product_detail_id = fd.product_detail_id
            JOIN attributes fa ON fa.attribute_id = fv.attribute_id
            LEFT JOIN attribute_options fo ON fo.option_id = fv.option_id
            WHERE fd.product_id = p.product_id AND fd.deleted_at IS NULL
              AND fa.code = :attrCode${n}
              AND (fo.value IN (:...attrVals${n}) OR fv.value_text IN (:...attrVals${n}))
          )`,
          { [`attrCode${n}`]: code, [`attrVals${n}`]: values },
        );
      }
    }
    if (filters.featured)
      qb.andWhere('(p.status & :featured) <> 0', { featured: ProductStatus.Featured });
    if (filters.newArrival)
      qb.andWhere('(p.status & :newArrival) <> 0', { newArrival: ProductStatus.New });
    if (filters.stockStatus === 'in') qb.andWhere('inventory.stockQuantity > 0');
    if (filters.stockStatus === 'out')
      qb.andWhere(
        'NOT EXISTS (SELECT 1 FROM product_details pv JOIN product_detail_inventory inv ON inv.product_detail_id = pv.product_detail_id WHERE pv.product_id = p.product_id AND inv.stock_quantity > 0)',
      );
    const sorts: Record<string, [string, 'ASC' | 'DESC']> = {
      name_asc: ['p.productName', 'ASC'],
      name_desc: ['p.productName', 'DESC'],
      oldest: ['p.createdAt', 'ASC'],
    };
    const [column, direction] = sorts[filters.sort ?? ''] ?? ['p.createdAt', 'DESC'];
    qb.orderBy(column, direction).addOrderBy('p.productId', 'DESC');
    const [items, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    await this.attachImages(items);
    for (const item of items) attachSellPrices(item.variants);
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      pages: Math.ceil(total / limit),
    };
  }
  findAllPaginated(page?: number, limit?: number, filters?: ProductFilters) {
    return this.list(page, limit, filters, true);
  }
  findAllPaginatedForAdmin(page?: number, limit?: number, filters?: ProductFilters) {
    return this.list(page, limit, filters);
  }
  findAllForAdminInventoryProduct(page?: number, limit?: number, filters?: ProductFilters) {
    return this.list(page, limit, filters);
  }
  findAllForAdminInventoryReceipt(page?: number, limit?: number, q?: string) {
    return this.list(page, limit, { q });
  }
  /**
   * Tìm thẳng SKU (product_detail) cho chứng từ kho: "iphone đỏ" → các SKU mà MỌI từ khoá đều có trong
   * tên sản phẩm + tên SKU + mã vạch + giá trị thuộc tính (không phân biệt hoa thường, dấu).
   */
  async searchSkus(q = '', limit = 30, createdBy?: number) {
    limit = Math.min(Math.max(Math.trunc(Number(limit)) || 30, 1), 50);
    const terms = String(q ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8);
    const params: unknown[] = [];
    const where = terms.map((term) => {
      params.push(`%${term.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
      return `s.hay LIKE public.unaccent_imm(lower($${params.length}))`;
    });
    let owner = '';
    if (createdBy !== undefined) {
      params.push(createdBy);
      owner = `AND p.created_by = $${params.length}`;
    }
    params.push(limit);
    const rows: SkuSearchRow[] = await this.ds.query(
      `WITH s AS (
        SELECT d.product_detail_id, d.product_id, d.name, d.barcode, d.tracking_type,
               p.product_name, p.image, u.name AS unit_name,
               public.unaccent_imm(lower(concat_ws(' ', p.product_name, d.name, d.barcode,
                 (SELECT string_agg(concat_ws(' ', o.label, o.value, v.value_text,
                          regexp_replace(v.value_number::text, '\\.?0+$', '')), ' ')
                    FROM product_detail_attribute_values v
                    LEFT JOIN attribute_options o ON o.option_id = v.option_id
                   WHERE v.product_detail_id = d.product_detail_id)))) AS hay
          FROM product_details d
          JOIN products p ON p.product_id = d.product_id
          LEFT JOIN product_units u ON u.unit_id = d.unit_id
         WHERE d.deleted_at IS NULL ${owner}
      )
      SELECT s.product_detail_id, s.product_id, s.name, s.barcode, s.tracking_type,
             s.product_name, s.image, s.unit_name,
             COALESCE((SELECT json_agg(json_build_object('warehouseId', i.warehouse_id, 'stockQuantity', i.stock_quantity))
                         FROM product_detail_inventory i WHERE i.product_detail_id = s.product_detail_id), '[]') AS inventory
        FROM s
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY s.product_name, s.name, s.product_detail_id
       LIMIT $${params.length}`,
      params,
    );
    return rows.map((r) => ({
      productDetailId: r.product_detail_id,
      variantId: r.product_detail_id,
      productId: r.product_id,
      productName: r.product_name,
      variantName: r.name,
      barcode: r.barcode,
      trackingType: r.tracking_type,
      unitName: r.unit_name,
      image: r.image,
      inventory: r.inventory,
    }));
  }
  async findOne(id: number) {
    const product = await this.repo.findOne({
      where: { productId: id },
      relations: {
        category: true,
        brand: true,
        variants: {
          prices: true,
          inventory: true,
          unit: true,
          attributeValues: { attribute: true, option: true },
        },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    for (const variant of product.variants ?? []) variant.prices = sellPricesOnly(variant.prices);
    attachSellPrices(product.variants);
    await this.attachImages([product]);
    return this.details.decorateProduct(product);
  }
  async findBySlug(slug: string) {
    const product = await this.repo.findOne({
      where: {
        slug,
        status: Raw((column) => `(${column} & :visible) <> 0`, { visible: ProductStatus.Visible }),
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    return this.findOne(product.productId);
  }
  private productFields(body: ProductBodyDto, currentStatus = ProductStatus.Visible) {
    const data: DeepPartial<Product> = {};
    for (const key of [
      'productName',
      'shortDescription',
      'longDescription',
      'origin',
      'slug',
      'weightGram',
      'lengthCm',
      'widthCm',
      'heightCm',
      'brandId',
    ] as const)
      if (body[key] !== undefined) Object.assign(data, { [key]: body[key] });
    if (body.product_name !== undefined) data.productName = body.product_name;
    if (body.status !== undefined) {
      const status = Number(body.status);
      if (!Number.isInteger(status) || status < 0 || status > 7)
        throw new BadRequestException('Invalid product status');
      data.status = status;
    }
    if (body.categoryId !== undefined || body.category_id !== undefined) {
      const raw = body.categoryId ?? body.category_id;
      if (raw == null) throw new BadRequestException(CATEGORY_REQUIRED);
      const categoryId = Number(raw);
      if (!Number.isInteger(categoryId) || categoryId <= 0)
        throw new BadRequestException('Danh mục không hợp lệ');
      data.categoryId = categoryId;
    }
    for (const key of ['userManual', 'cautionNotes'] as const) {
      const raw = body[key];
      if (raw === undefined) continue;
      let value: unknown;
      try {
        value = typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch {
        throw new BadRequestException(`Invalid ${key} JSON`);
      }
      Object.assign(data, { [key]: value });
    }
    if (body.featured !== undefined) {
      const status = data.status ?? currentStatus;
      data.status =
        body.featured === true ? status | ProductStatus.Featured : status & ~ProductStatus.Featured;
    }
    return data;
  }
  private async fileUrl(file: Express.Multer.File) {
    return file.filename ? `/uploads/${file.filename}` : this.uploads.uploadFile(file);
  }
  async create(
    body: ProductBodyDto,
    images: { file: Express.Multer.File; isPrimary: boolean }[] = [],
    req?: { user?: AuthUser },
  ) {
    const user = req?.user ?? null;
    const fields = this.productFields(body);
    if (!fields.productName?.trim()) throw new BadRequestException('productName is required');
    fields.slug ??= slugify(fields.productName, { lower: true, strict: true, locale: 'vi' });
    const creator = actorId(user);
    if (creator) Object.assign(fields, { createdBy: creator, updatedBy: creator });
    if (!fields.categoryId) throw new BadRequestException(CATEGORY_REQUIRED);
    const tagNames = parseTagNames(body.tags);
    let touched: number[] = [];
    const created = await this.ds.transaction(async (manager) => {
      await assertCategory(manager, fields.categoryId);
      if (fields.brandId) await assertBrand(manager, fields.brandId);
      const product = await manager.save(manager.create(Product, fields));
      const urls: string[] = [];
      for (const image of images) urls.push(await this.fileUrl(image.file));
      await addImages(manager, PRODUCT_IMAGE_TABLE, product.productId, urls, creator);
      // Ảnh đại diện: ảnh được chọn, không thì ảnh đầu.
      const avatar = urls[images.findIndex((i) => i.isPrimary)] ?? urls[0];
      if (avatar)
        await manager.update(Product, { productId: product.productId }, { image: avatar });
      if (tagNames) await setProductTags(manager, product.productId, tagNames, creator);
      touched = await this.details.saveDetails(
        manager,
        product,
        body.variants ?? body.details ?? [],
        user,
      );
      return product.productId;
    });
    await this.details.syncPlatform(touched);
    return this.findOne(created);
  }
  async update(
    id: number,
    body: ProductBodyDto,
    files: Express.Multer.File[] = [],
    req?: { user?: AuthUser },
  ) {
    const user = req?.user ?? null;
    let touched: number[] = [];
    const tagNames = parseTagNames(body.tags);
    await this.ds.transaction(async (manager) => {
      const product = await manager.findOne(Product, { where: { productId: id } });
      if (!product) throw new NotFoundException('Product not found');
      const [owner]: ProductOwnerRow[] = await manager.query(
        'SELECT created_by FROM products WHERE product_id = $1 FOR UPDATE',
        [id],
      );
      assertOwnerOrAdmin(user, owner?.created_by, 'sản phẩm này');
      const fields = this.productFields(body, product.status);
      if (fields.categoryId) await assertCategory(manager, fields.categoryId);
      if (fields.brandId) await assertBrand(manager, fields.brandId);
      manager.merge(Product, product, fields);
      if (!product.categoryId) throw new BadRequestException(CATEGORY_REQUIRED);
      await manager.save(product);
      await this.updateImages(manager, product, body, files, actorId(user));
      if (tagNames) await setProductTags(manager, id, tagNames, actorId(user));
      const detailInputs = body.variants ?? body.details;
      if (detailInputs)
        touched = await this.details.saveDetails(manager, product, detailInputs, user);
    });
    await this.details.syncPlatform(touched);
    return this.findOne(id);
  }
  /**
   * Cập nhật ảnh sản phẩm (bảng images, ref_table = 'products'). Ảnh đại diện ở cột products.image.
   * - imageManifest: danh sách ảnh giữ lại ({ imageId }) + ảnh mới ({ newImageIndex }); ảnh cũ không có trong
   *   manifest bị xoá mềm (status = DELETE). isPrimary chọn ảnh đại diện (mặc định giữ ảnh cũ / ảnh đầu).
   * - images (FE cũ): isPrimary chọn ảnh đại diện; newImages thêm vào cuối.
   * Thứ tự hiển thị theo id (ảnh mới ở cuối); không còn sắp xếp lại thứ tự.
   */
  private async updateImages(
    manager: EntityManager,
    product: Product,
    body: ProductBodyDto,
    files: Express.Multer.File[],
    actor: number | null,
  ) {
    const id = product.productId;
    const newImageFiles = files.filter((file) => file.fieldname === 'newImages');
    if (body.imageManifest === undefined && body.images === undefined && !newImageFiles.length)
      return;
    const current = (await loadImages(manager, PRODUCT_IMAGE_TABLE, [id])).get(id) ?? [];
    const byId = new Map(current.map((image) => [image.id, image]));
    let avatar: string | null | undefined; // undefined = không đổi
    let finalUrls: string[];

    if (body.imageManifest !== undefined) {
      if (!Array.isArray(body.imageManifest))
        throw new BadRequestException('imageManifest must be an array');
      const usedImageIds = new Set<number>();
      const usedNewImageIndexes = new Set<number>();
      const manifest = body.imageManifest.map((input: ImageManifestItemDto) => {
        if (!input || typeof input !== 'object')
          throw new BadRequestException('Invalid image metadata');
        if (input.imageId !== undefined && input.imageId !== null) {
          const imageId = Number(input.imageId);
          const image = byId.get(imageId);
          if (!Number.isInteger(imageId) || !image || usedImageIds.has(imageId))
            throw new BadRequestException('Image does not belong to this product');
          usedImageIds.add(imageId);
          return { input, image };
        }
        const newImageIndex = input.newImageIndex;
        if (
          newImageIndex === undefined ||
          !Number.isInteger(newImageIndex) ||
          newImageIndex < 0 ||
          newImageIndex >= newImageFiles.length ||
          usedNewImageIndexes.has(newImageIndex)
        )
          throw new BadRequestException('Invalid new image metadata');
        usedNewImageIndexes.add(newImageIndex);
        return { input, file: newImageFiles[newImageIndex] };
      });
      if (usedNewImageIndexes.size !== newImageFiles.length)
        throw new BadRequestException('Each uploaded image needs a manifest entry');

      await deleteImages(
        manager,
        PRODUCT_IMAGE_TABLE,
        id,
        actor,
        current.filter((image) => !usedImageIds.has(image.id)).map((image) => image.id),
      );
      const entries: { url: string; primary: boolean }[] = [];
      for (const item of manifest)
        entries.push({
          url: item.image ? item.image.imageUrl : await this.fileUrl(item.file),
          primary: item.input.isPrimary === true,
        });
      await addImages(
        manager,
        PRODUCT_IMAGE_TABLE,
        id,
        manifest.flatMap((item, i) => (item.image ? [] : [entries[i].url])),
        actor,
      );
      finalUrls = entries.map((e) => e.url);
      avatar = entries.find((e) => e.primary)?.url;
    } else {
      if (body.images !== undefined) {
        if (!Array.isArray(body.images)) throw new BadRequestException('images must be an array');
        for (const input of body.images) {
          const image = byId.get(Number(input?.imageId));
          if (!image) throw new BadRequestException('Image does not belong to this product');
          if (input.isPrimary === true) avatar = image.imageUrl;
        }
      }
      const urls: string[] = [];
      for (const file of newImageFiles) urls.push(await this.fileUrl(file));
      await addImages(manager, PRODUCT_IMAGE_TABLE, id, urls, actor);
      finalUrls = [...current.map((image) => image.imageUrl), ...urls];
    }
    // Ảnh đại diện cũ bị xoá hoặc chưa có → lấy ảnh đầu còn lại.
    if (avatar === undefined && !(product.image && finalUrls.includes(product.image)))
      avatar = finalUrls[0] ?? null;
    if (avatar !== undefined && avatar !== product.image) {
      await manager.update(Product, { productId: id }, { image: avatar, updatedBy: actor });
      product.image = avatar;
    }
  }

  /**
   * Chỉ admin hoặc người tạo. Sản phẩm có SKU đã phát sinh đơn/kho → ẩn sản phẩm (bỏ cờ Visible)
   * và xoá mềm các SKU; chưa phát sinh → xoá cứng.
   */
  async remove(id: number, req?: { user?: AuthUser }) {
    return this.ds.transaction(async (m) => {
      const [row]: ProductOwnerRow[] = await m.query(
        'SELECT product_id, created_by, status FROM products WHERE product_id = $1 FOR UPDATE',
        [id],
      );
      if (!row) throw new NotFoundException('Product not found');
      assertOwnerOrAdmin(req?.user, row.created_by, 'sản phẩm này');
      const details = await m.find(ProductDetail, { where: { productId: id } });
      let used = false;
      for (const d of details) if (await this.details.isUsed(m, d.productDetailId)) used = true;
      if (!used) {
        await deleteImages(m, PRODUCT_IMAGE_TABLE, id, actorId(req?.user));
        await m.delete(Product, { productId: id });
        return { mode: 'hard' as const };
      }
      await m.query('UPDATE products SET status = status & ~$2::int WHERE product_id = $1', [
        id,
        ProductStatus.Visible,
      ]);
      await m.query(
        'UPDATE product_details SET deleted_at = COALESCE(deleted_at, now()), status = 0 WHERE product_id = $1',
        [id],
      );
      return { mode: 'soft' as const };
    });
  }
  async buildHomeDataUltraFast() {
    const [newProducts, featuredProducts, promotionProducts] = await Promise.all([
      // "Mới về": mọi sản phẩm đang bật Hiển thị (đang bán), mới tạo trước — không cần cờ Mới.
      this.list(1, 20, {}, true),
      this.list(1, 20, { featured: true }, true),
      this.list(1, 20, { discount: true }, true),
    ]);
    const now = new Date();
    const toCard = (product: Product) => {
      const prices = (product.variants ?? [])
        .flatMap((variant) => variant.prices ?? [])
        .filter((price) => price.startAt <= now && (!price.endAt || price.endAt > now));
      const minimum = (type: string) =>
        Math.min(
          Infinity,
          ...prices.filter((price) => price.priceType === type).map((price) => Number(price.price)),
        );
      const base = minimum('base');
      const final = Math.min(base, minimum('promo'));
      return {
        productId: product.productId,
        productName: product.productName,
        slug: product.slug,
        status: product.status,
        imageUrl: product.image ?? product.images?.[0]?.imageUrl ?? null,
        tags: product.tags ?? [],
        basePrice: Number.isFinite(base) ? base : null,
        finalPrice: Number.isFinite(final) ? final : null,
      };
    };
    return {
      newProducts: newProducts.items.map(toCard),
      featuredProducts: featuredProducts.items.map(toCard),
      promotionProducts: promotionProducts.items.map(toCard),
    };
  }
  getHomeDataUltraFast() {
    return this.buildHomeDataUltraFast();
  }
}
