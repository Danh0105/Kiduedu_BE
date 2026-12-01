import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, DeepPartial, EntityManager, Raw, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { ProductImage } from '../product-image/product-image.entity';
import { ProductDetail } from '../product-details/entities/product-detail.entity';
import { ProductDetailsService } from '../product-details/product-details.service';
import { AuthUser, actorId, assertOwnerOrAdmin } from '../common/auth/ownership';
import { UploadService } from '../upload/upload.service';
import slugify from 'slugify';

const ProductStatus = {
  New: 1,
  Featured: 2,
  Visible: 4,
};

interface ProductFilters {
  categoryId?: number;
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
  private async list(page = 1, limit = 20, filters: ProductFilters = {}, publicOnly = false) {
    ({ page, limit } = this.pagination(page, limit));
    const qb = this.repo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.images', 'image')
      .leftJoinAndSelect('p.category', 'category')
      .leftJoinAndSelect('p.variants', 'variant', 'variant.deletedAt IS NULL')
      .leftJoinAndSelect('variant.prices', 'prices')
      .leftJoinAndSelect('variant.inventory', 'inventory');
    if (publicOnly) qb.andWhere('(p.status & :visible) <> 0', { visible: ProductStatus.Visible });
    if (filters.status !== undefined) qb.andWhere('p.status = :status', { status: filters.status });
    if (filters.categoryId)
      qb.andWhere('p.categoryId = :categoryId', { categoryId: filters.categoryId });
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
  async findOne(id: number) {
    const product = await this.repo.findOne({
      where: { productId: id },
      relations: {
        images: true,
        category: true,
        variants: {
          prices: true,
          inventory: true,
          unit: true,
          attributeValues: { attribute: true, option: true },
        },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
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
  private productFields(
    body: Record<string, any>,
    currentStatus = ProductStatus.Visible,
  ): DeepPartial<Product> {
    const data: DeepPartial<Product> = {};
    for (const key of ['productName', 'shortDescription', 'longDescription', 'origin', 'slug'])
      if (body[key] !== undefined) data[key] = body[key];
    if (body.product_name !== undefined) data.productName = body.product_name;
    if (body.status !== undefined) {
      const status = Number(body.status);
      if (!Number.isInteger(status) || status < 0 || status > 7)
        throw new BadRequestException('Invalid product status');
      data.status = status;
    }
    if (body.categoryId !== undefined || body.category_id !== undefined)
      data.categoryId = Number(body.categoryId ?? body.category_id);
    for (const key of ['userManual', 'cautionNotes'])
      if (body[key] !== undefined) {
        try {
          data[key] = typeof body[key] === 'string' ? JSON.parse(body[key]) : body[key];
        } catch {
          throw new BadRequestException(`Invalid ${key} JSON`);
        }
      }
    if (body.featured !== undefined) {
      const status = data.status ?? currentStatus;
      data.status =
        body.featured === true || body.featured === 'true'
          ? status | ProductStatus.Featured
          : status & ~ProductStatus.Featured;
    }
    return data;
  }
  private async fileUrl(file: Express.Multer.File) {
    return file.filename ? `/uploads/${file.filename}` : this.uploads.uploadFile(file);
  }
  async create(
    body: Record<string, any>,
    images: { file: Express.Multer.File; isPrimary: boolean }[] = [],
    variantFiles: Express.Multer.File[] = [],
    req?: { user?: AuthUser },
  ) {
    const user = req?.user ?? null;
    const fields = this.productFields(body);
    if (!fields.productName?.trim()) throw new BadRequestException('productName is required');
    fields.slug ??= slugify(fields.productName, { lower: true, strict: true, locale: 'vi' });
    const creator = actorId(user);
    if (creator) fields.createdBy = { user_id: creator };
    let touched: number[] = [];
    const created = await this.ds.transaction(async (manager) => {
      const product = await manager.save(manager.create(Product, fields));
      for (const [sortOrder, image] of images.entries())
        await manager.save(
          manager.create(ProductImage, {
            productId: product.productId,
            imageUrl: await this.fileUrl(image.file),
            isPrimary: image.isPrimary,
            sortOrder,
          }),
        );
      touched = await this.details.saveDetails(
        manager,
        product,
        body.variants ?? body.details ?? [],
        variantFiles,
        user,
      );
      return product.productId;
    });
    await this.details.syncPlatform(touched);
    return this.findOne(created);
  }
  async update(
    id: number,
    body: Record<string, any>,
    files: Express.Multer.File[] = [],
    req?: { user?: AuthUser },
  ) {
    const user = req?.user ?? null;
    let touched: number[] = [];
    await this.ds.transaction(async (manager) => {
      const product = await manager.findOne(Product, { where: { productId: id } });
      if (!product) throw new NotFoundException('Product not found');
      const [owner] = await manager.query(
        'SELECT created_by FROM products WHERE product_id = $1 FOR UPDATE',
        [id],
      );
      assertOwnerOrAdmin(user, owner?.created_by, 'sản phẩm này');
      manager.merge(Product, product, this.productFields(body, product.status));
      await manager.save(product);
      const newImageFiles = files.filter((file) => file.fieldname === 'newImages');
      if (body.imageManifest !== undefined) {
        if (!Array.isArray(body.imageManifest))
          throw new BadRequestException('imageManifest must be an array');

        const currentImages = await manager.find(ProductImage, { where: { productId: id } });
        const currentImagesById = new Map(currentImages.map((image) => [image.imageId, image]));
        const usedImageIds = new Set<number>();
        const usedNewImageIndexes = new Set<number>();

        const manifest = body.imageManifest.map((input: any) => {
          if (!input || typeof input !== 'object')
            throw new BadRequestException('Invalid image metadata');

          if (input.imageId !== undefined && input.imageId !== null) {
            const imageId = Number(input.imageId);
            const image = currentImagesById.get(imageId);
            if (!Number.isInteger(imageId) || !image || usedImageIds.has(imageId))
              throw new BadRequestException('Image does not belong to this product');
            usedImageIds.add(imageId);
            return { input, image };
          }

          const newImageIndex = input.newImageIndex;
          if (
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

        const removedImages = currentImages.filter((image) => !usedImageIds.has(image.imageId));
        if (removedImages.length > 0) await manager.remove(removedImages);

        const requestedPrimaryIndex = manifest.findIndex(({ input }) => input.isPrimary === true);
        const primaryIndex =
          requestedPrimaryIndex >= 0 ? requestedPrimaryIndex : manifest.length ? 0 : -1;

        for (const [sortOrder, item] of manifest.entries()) {
          const image = item.image
            ? item.image
            : manager.create(ProductImage, {
                productId: id,
                imageUrl: await this.fileUrl(item.file!),
              });
          image.altText = item.input.altText == null ? image.altText : String(item.input.altText);
          image.isPrimary = sortOrder === primaryIndex;
          image.sortOrder = sortOrder;
          await manager.save(image);
        }
      } else {
        if (body.images !== undefined) {
          if (!Array.isArray(body.images)) throw new BadRequestException('images must be an array');
          for (const input of body.images) {
            const image = await manager.findOne(ProductImage, {
              where: { imageId: Number(input?.imageId), productId: id },
            });
            if (!image) throw new BadRequestException('Image does not belong to this product');
            if (input.isPrimary !== undefined) image.isPrimary = input.isPrimary === true;
            if (input.altText !== undefined) image.altText = String(input.altText);
            if (input.sortOrder !== undefined) {
              const order = Number(input.sortOrder);
              if (!Number.isInteger(order) || order < 0)
                throw new BadRequestException('Invalid image sort order');
              image.sortOrder = order;
            }
            await manager.save(image);
          }
        }
        const currentImageCount = newImageFiles.length
          ? await manager.count(ProductImage, { where: { productId: id } })
          : 0;
        for (const [index, file] of newImageFiles.entries())
          await manager.save(
            manager.create(ProductImage, {
              productId: id,
              imageUrl: await this.fileUrl(file),
              isPrimary: currentImageCount === 0 && index === 0,
              sortOrder: currentImageCount + index,
            }),
          );
      }
      const detailInputs = body.variants ?? body.details;
      if (detailInputs)
        touched = await this.details.saveDetails(manager, product, detailInputs, files, user);
    });
    await this.details.syncPlatform(touched);
    return this.findOne(id);
  }
  /**
   * Chỉ admin hoặc người tạo. Sản phẩm có SKU đã phát sinh đơn/kho → ẩn sản phẩm (bỏ cờ Visible)
   * và xoá mềm các SKU; chưa phát sinh → xoá cứng.
   */
  async remove(id: number, req?: { user?: AuthUser }) {
    return this.ds.transaction(async (m) => {
      const [row] = await m.query(
        'SELECT product_id, created_by, status FROM products WHERE product_id = $1 FOR UPDATE',
        [id],
      );
      if (!row) throw new NotFoundException('Product not found');
      assertOwnerOrAdmin(req?.user, row.created_by, 'sản phẩm này');
      const details = await m.find(ProductDetail, { where: { productId: id } });
      let used = false;
      for (const d of details) if (await this.details.isUsed(m, d.productDetailId)) used = true;
      if (!used) {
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
      this.list(1, 20, { newArrival: true }, true),
      this.list(1, 20, { featured: true }, true),
      this.list(1, 20, { discount: true }, true),
    ]);
    const now = new Date();
    const toCard = (product: Product) => {
      const images = [...product.images].sort(
        (a, b) =>
          Number(b.isPrimary) - Number(a.isPrimary) ||
          a.sortOrder - b.sortOrder ||
          a.imageId - b.imageId,
      );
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
        imageUrl: images[0]?.imageUrl ?? null,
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
