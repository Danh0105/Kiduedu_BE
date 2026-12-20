import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import {
  ProductDetail,
  TRACKING_TYPES,
  ALLOCATION_STRATEGIES,
} from './entities/product-detail.entity';
import { ProductDetailPrice } from './entities/product-detail-price.entity';
import { ProductDetailAttributeValue } from './entities/product-detail-attribute-value.entity';
import { Attribute } from 'src/products/entities/attribute.entity';
import { Product } from 'src/products/entities/product.entity';
import { ProductUnit } from 'src/product-units/product-unit.entity';
import { InventoryPlatformConfig } from 'src/inventory-platform/inventory-platform.config';
import { InventoryPlatformLinksService } from 'src/inventory-platform/inventory-platform-links.service';
import { AuthUser, actorId, assertOwnerOrAdmin } from 'src/common/auth/ownership';
import {
  AttrDef,
  AttrInput,
  ValueRow,
  axisSignature,
  buildDetailName,
  cartesian,
  findDuplicateSignatures,
  isOptionAttr,
  normalizeAttributeValues,
} from './product-detail-eav';
import { ListVariantsQuery } from 'src/product-variant/dto/list-variant-query.dto';
import { PRICE_TYPES, sellPricesOnly } from './price-types';
import { DetailInputDto } from './dto/detail-input.dto';

/** Body một product detail — xem DetailInputDto (đã qua ValidationPipe). */
export type DetailInput = DetailInputDto;

/** Thuộc tính đã chuẩn hoá trả cho client (formatAttributes). */
export type FormattedAttribute = Record<string, unknown>;

/** Nhóm option sản phẩm đang dùng (axesOf). */
export interface ProductAxis {
  attributeId: number;
  code: string;
  name: string;
  options: { optionId: number; value: string; label: string }[];
}

/** Dòng raw SQL dùng trong service. */
interface UsedRow {
  used: boolean;
}
interface RegclassRow {
  ok: boolean;
}
interface ProductLockRow {
  product_id: number | string;
  category_id: number | string | null;
  created_by: number | string | null;
}
interface CurrentPriceRow {
  product_detail_id: number | string;
  price: string | number;
  price_type: string;
  currency_code: string;
}

const DEFAULT_UNIT_CODE = 'pcs';

@Injectable()
export class ProductDetailsService {
  private readonly logger = new Logger(ProductDetailsService.name);

  constructor(
    @InjectRepository(ProductDetail) private readonly details: Repository<ProductDetail>,
    private readonly ds: DataSource,
    private readonly platformCfg: InventoryPlatformConfig,
    private readonly platformLinks: InventoryPlatformLinksService,
  ) {}

  // ================================================================ definitions
  /**
   * Thuộc tính dùng chung toàn hệ thống: mọi product detail dùng được mọi thuộc tính đang hoạt động
   * (vd "Chất liệu" khai báo một lần, áo thun đỏ và áo thun trắng cùng dùng).
   */
  async loadDefs(m: EntityManager): Promise<AttrDef[]> {
    const attrs = await m.find(Attribute, { where: { status: 1 }, relations: { options: true } });
    return attrs
      .map((a) => ({
        attributeId: a.attributeId,
        code: a.code,
        name: a.name,
        dataType: a.dataType,
        unit: a.unit,
        options: (a.options ?? [])
          .sort((x, y) => x.sortOrder - y.sortOrder || x.optionId - y.optionId)
          .map((o) => ({ optionId: o.optionId, value: o.value, label: o.label, status: o.status })),
      }))
      .sort((x, y) => x.attributeId - y.attributeId);
  }

  private async defaultUnitId(m: EntityManager): Promise<number | null> {
    const unit = await m.findOne(ProductUnit, { where: { code: DEFAULT_UNIT_CODE } });
    return unit?.unitId ?? null;
  }

  /** SKU đã phát sinh đơn/kho (hoặc đã có item trên Platform) → khoá kiểu theo dõi & đơn vị, không xoá cứng. */
  async isUsed(m: EntityManager | DataSource, detailId: number): Promise<boolean> {
    const [row]: UsedRow[] = await m.query(
      `SELECT EXISTS (SELECT 1 FROM order_items WHERE product_detail_id = $1)
           OR EXISTS (SELECT 1 FROM inventory_receipt_items WHERE product_detail_id = $1)
           OR EXISTS (SELECT 1 FROM inventory_issue_items WHERE product_detail_id = $1)
           OR EXISTS (SELECT 1 FROM inventory_transfer_items WHERE product_detail_id = $1)
           OR EXISTS (SELECT 1 FROM product_detail_inventory WHERE product_detail_id = $1) AS used`,
      [detailId],
    );
    if (row?.used) return true;
    const [reg]: RegclassRow[] = await m.query(
      `SELECT to_regclass('public.inventory_platform_links') IS NOT NULL AS ok`,
    );
    if (!reg?.ok) return false;
    const [link]: unknown[] = await m.query(
      `SELECT 1 FROM inventory_platform_links WHERE kind = 'variant' AND local_id = $1 LIMIT 1`,
      [detailId],
    );
    return Boolean(link);
  }

  // ================================================================ save (create/update product)
  /**
   * Lưu danh sách product detail của một sản phẩm trong transaction của caller.
   * Trả về id các detail đã lưu (để đồng bộ Platform sau commit).
   */
  async saveDetails(
    m: EntityManager,
    product: Pick<Product, 'productId' | 'categoryId'>,
    inputs: DetailInput[],
    user?: AuthUser | null,
  ): Promise<number[]> {
    if (!Array.isArray(inputs)) throw new BadRequestException('variants/details phải là mảng');
    const defs = await this.loadDefs(m);
    const touched: number[] = [];
    let defaultUnit: number | null | undefined;

    for (const input of inputs) {
      if (!input || typeof input !== 'object')
        throw new BadRequestException('Dữ liệu sản phẩm chi tiết không hợp lệ');
      const id = Number(input.productDetailId ?? input.variantId) || undefined;
      const detail = id
        ? await m.findOne(ProductDetail, {
            where: { productDetailId: id, productId: product.productId },
          })
        : m.create(ProductDetail, {
            productId: product.productId,
            status: 1,
            specs: {},
            createdBy: actorId(user),
            trackingType: 'BATCH',
            allocationStrategy: 'FIFO',
            requireExpiry: false,
          });
      if (!detail)
        throw new BadRequestException(`Sản phẩm chi tiết ${id} không thuộc sản phẩm này`);
      if (detail.deletedAt) throw new BadRequestException(`Sản phẩm chi tiết ${id} đã bị xoá`);

      const used = id ? await this.isUsed(m, detail.productDetailId) : false;
      await this.applyFields(m, detail, input, used);
      if (detail.unitId == null) {
        defaultUnit ??= await this.defaultUnitId(m);
        detail.unitId = defaultUnit;
      }

      const rows =
        input.attributes !== undefined ? normalizeAttributeValues(defs, input.attributes) : null;
      const name = String(input.name ?? input.variantName ?? '').trim();
      if (name) detail.name = name;
      else if (!detail.name) {
        const auto = rows ? buildDetailName(defs, rows) : null;
        if (!auto)
          throw new BadRequestException(
            'Tên sản phẩm chi tiết là bắt buộc (hoặc chọn option để tự đặt tên)',
          );
        detail.name = auto;
      }

      await m.save(detail);
      if (rows) await this.replaceValues(m, detail.productDetailId, rows);
      if (input.endPromo === true) await this.endPromo(m, detail.productDetailId);
      if (input.prices !== undefined) await this.addPrices(m, detail.productDetailId, input.prices);
      touched.push(detail.productDetailId);
    }

    await this.assertUniqueAxes(m, product.productId, defs);
    return touched;
  }

  private async applyFields(m: EntityManager, d: ProductDetail, input: DetailInput, used: boolean) {
    if (input.barcode !== undefined)
      d.barcode = input.barcode ? String(input.barcode).trim().slice(0, 100) : null;
    if (input.specs !== undefined) d.specs = input.specs ?? {};
    if (input.status !== undefined) {
      const s = Number(input.status);
      if (![0, 1].includes(s)) throw new BadRequestException('status phải là 0 hoặc 1');
      d.status = s;
    }
    const lockedChange = (field: string) => {
      throw new ConflictException({
        statusCode: 409,
        code: 'TRACKING_TYPE_LOCKED',
        message: `Không đổi được ${field} vì sản phẩm chi tiết đã phát sinh đơn hàng/kho`,
      });
    };
    if (input.trackingType !== undefined) {
      const t = String(input.trackingType).toUpperCase();
      if (!(TRACKING_TYPES as readonly string[]).includes(t))
        throw new BadRequestException(`trackingType phải là ${TRACKING_TYPES.join('/')}`);
      if (used && t !== d.trackingType) lockedChange('kiểu theo dõi tồn');
      d.trackingType = t as ProductDetail['trackingType'];
    }
    if (input.unitId !== undefined) {
      const unitId = input.unitId == null ? null : Number(input.unitId);
      if (unitId != null) {
        const unit = await m.findOne(ProductUnit, { where: { unitId } });
        if (!unit || unit.status !== 1)
          throw new BadRequestException('Đơn vị tính không tồn tại hoặc đã ngừng dùng');
      }
      if (used && unitId !== d.unitId) lockedChange('đơn vị tính');
      d.unitId = unitId;
    }
    if (input.requireExpiry !== undefined) d.requireExpiry = input.requireExpiry === true;
    if (input.allocationStrategy !== undefined) {
      const a = String(input.allocationStrategy).toUpperCase();
      if (!(ALLOCATION_STRATEGIES as readonly string[]).includes(a))
        throw new BadRequestException(
          `allocationStrategy phải là ${ALLOCATION_STRATEGIES.join('/')}`,
        );
      d.allocationStrategy = a as ProductDetail['allocationStrategy'];
    } else if (input.requireExpiry !== undefined && !d.productDetailId) {
      // Hàng có hạn dùng mặc định xuất hết hạn trước.
      d.allocationStrategy = d.requireExpiry ? 'FEFO' : 'FIFO';
    }
    if (input.lowStockThreshold !== undefined) {
      const v = input.lowStockThreshold;
      const n = v == null ? null : Number(v);
      if (n != null && (!Number.isInteger(n) || n < 0))
        throw new BadRequestException('lowStockThreshold phải là số nguyên ≥ 0');
      d.lowStockThreshold = n;
    }
    if ((d.trackingType === 'SERIAL' || d.trackingType === 'BATCH_SERIAL') && d.unitId != null) {
      const unit = await m.findOne(ProductUnit, { where: { unitId: d.unitId } });
      if (unit?.allowsFraction)
        throw new BadRequestException('Hàng quản lý serial phải dùng đơn vị không cho số lẻ');
    }
  }

  private async replaceValues(
    m: EntityManager,
    detailId: number,
    rows: ValueRow[],
    onlyAttributeIds?: number[],
  ) {
    await m.delete(ProductDetailAttributeValue, {
      productDetailId: detailId,
      ...(onlyAttributeIds ? { attributeId: In(onlyAttributeIds) } : {}),
    });
    if (rows.length) {
      await m.save(
        rows.map((r) => m.create(ProductDetailAttributeValue, { ...r, productDetailId: detailId })),
      );
    }
  }

  /**
   * Thêm giá mới (giữ lịch sử). Giá cũ cùng loại đang mở tại thời điểm giá mới bắt đầu được đóng
   * (end_at = start_at mới), để luôn chỉ có một giá hiệu lực mỗi loại.
   */
  private async addPrices(m: EntityManager, detailId: number, prices: DetailInput['prices']) {
    if (!Array.isArray(prices)) throw new BadRequestException('prices phải là mảng');
    for (const price of prices) {
      const value = Number(price?.price);
      const type = price?.priceType ?? 'base';
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        !(PRICE_TYPES as readonly string[]).includes(type)
      )
        throw new BadRequestException('Giá không hợp lệ (loại giá: base, promo hoặc cost)');
      const startAt = price.startAt ? new Date(price.startAt) : new Date();
      const endAt = price.endAt ? new Date(price.endAt) : null;
      if (Number.isNaN(startAt.getTime()) || (endAt && Number.isNaN(endAt.getTime())))
        throw new BadRequestException('Thời gian áp dụng giá không hợp lệ');
      if (endAt && endAt <= startAt)
        throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu');
      await m
        .createQueryBuilder()
        .update(ProductDetailPrice)
        .set({ endAt: startAt })
        .where('product_detail_id = :detailId AND price_type = :type', { detailId, type })
        .andWhere('start_at < :startAt AND (end_at IS NULL OR end_at > :startAt)', { startAt })
        .execute();
      await m.save(
        m.create(ProductDetailPrice, {
          productDetailId: detailId,
          price: value,
          priceType: type,
          currencyCode: price.currencyCode ?? 'VND',
          startAt,
          endAt,
        }),
      );
    }
  }

  /** Kết thúc khuyến mãi: KM đang chạy đóng ngay, KM hẹn trước bị huỷ (end_at = start_at). */
  private async endPromo(m: EntityManager, detailId: number) {
    await m
      .createQueryBuilder()
      .update(ProductDetailPrice)
      .set({ endAt: () => 'GREATEST(start_at, NOW())' })
      .where("product_detail_id = :detailId AND price_type = 'promo'", { detailId })
      .andWhere('(end_at IS NULL OR end_at > NOW())')
      .execute();
  }

  /** Hai product detail (chưa xoá) cùng sản phẩm không được trùng tổ hợp trục biến thể. */
  private async assertUniqueAxes(m: EntityManager, productId: number, defs: AttrDef[]) {
    const list = await m.find(ProductDetail, {
      where: { productId, deletedAt: IsNull() },
      relations: { attributeValues: true },
    });
    const dup = findDuplicateSignatures(
      list.map((d) => ({
        id: d.productDetailId,
        signature: axisSignature(defs, d.attributeValues ?? []),
      })),
    );
    if (dup.length) {
      throw new ConflictException({
        statusCode: 409,
        code: 'DUPLICATE_VARIANT_COMBINATION',
        message: 'Có sản phẩm chi tiết trùng tổ hợp thuộc tính (vd cùng Màu + Size)',
        productDetailIds: dup,
      });
    }
  }

  // ================================================================ generate / common attributes
  /** Sinh các product detail còn thiếu từ các option đã chọn cho từng trục. axes: { [code|attributeId]: optionId[] }. */
  async generate(productId: number, axes: Record<string, (number | string)[]>, user: AuthUser) {
    const created = await this.ds.transaction(async (m) => {
      await this.lockProduct(m, productId, user);
      const defs = await this.loadDefs(m);
      if (!axes || typeof axes !== 'object' || !Object.keys(axes).length)
        throw new BadRequestException('Chọn ít nhất một nhóm option');
      const keys = Object.keys(axes);
      const axisDefs = keys.map((k) =>
        defs.find((d) => d.code === k || String(d.attributeId) === k),
      );
      const unknown = keys.filter((k, i) => !isOptionAttr(axisDefs[i]));
      if (unknown.length)
        throw new BadRequestException(
          `Không phải nhóm option (thuộc tính kiểu SELECT): ${unknown.join(', ')}`,
        );
      const lists = (axisDefs as AttrDef[]).map((d, i) => {
        const refs = axes[keys[i]];
        if (!Array.isArray(refs) || !refs.length)
          throw new BadRequestException(`Chọn ít nhất một giá trị cho ${d.name}`);
        return [
          ...new Set(
            refs.map(
              (r) =>
                normalizeAttributeValues([d], [{ attributeId: d.attributeId, optionId: r }])[0]
                  .optionId!,
            ),
          ),
        ].map((optionId) => ({ attributeId: d.attributeId, optionId }));
      });
      const combos = cartesian(lists);
      if (combos.length > 200) throw new BadRequestException('Tối đa 200 tổ hợp mỗi lần');

      const existing = await m.find(ProductDetail, {
        where: { productId, deletedAt: IsNull() },
        relations: { attributeValues: true },
      });
      const have = new Set(
        existing.map((d) => axisSignature(defs, d.attributeValues ?? [])).filter(Boolean),
      );
      const unitId = await this.defaultUnitId(m);
      const out: ProductDetail[] = [];
      for (const combo of combos) {
        const rows: ValueRow[] = combo.map((c) => ({
          attributeId: c.attributeId,
          optionId: c.optionId,
          valueText: null,
          valueNumber: null,
          valueBoolean: null,
          valueDate: null,
        }));
        const sig = axisSignature(defs, rows);
        if (sig && have.has(sig)) continue;
        const d = await m.save(
          m.create(ProductDetail, {
            productId,
            name: buildDetailName(defs, rows) ?? 'Mới',
            status: 0, // nháp: điền giá rồi bật bán
            specs: {},
            unitId,
            trackingType: 'BATCH',
            allocationStrategy: 'FIFO',
            requireExpiry: false,
            createdBy: actorId(user),
          }),
        );
        await this.replaceValues(m, d.productDetailId, rows);
        out.push(d);
      }
      return out.map((d) => d.productDetailId);
    });
    return this.listForProduct(productId, { includeDeleted: false, ids: created });
  }

  /** Ghi một (vài) thuộc tính KHÔNG phải trục cho mọi product detail của sản phẩm (vd Xuất xứ). */
  async applyCommonAttributes(productId: number, inputs: AttrInput[], user: AuthUser) {
    await this.ds.transaction(async (m) => {
      await this.lockProduct(m, productId, user);
      const defs = await this.loadDefs(m);
      const rows = normalizeAttributeValues(defs, inputs);
      const ids = [
        ...new Set(
          (inputs ?? []).map(
            (i) =>
              defs.find((d) => d.attributeId === Number(i.attributeId) || d.code === i.code)!
                .attributeId,
          ),
        ),
      ];
      const options = defs.filter((d) => isOptionAttr(d) && ids.includes(d.attributeId));
      if (options.length)
        throw new BadRequestException(
          `Nhóm option gán theo từng SKU, không áp dụng chung được: ${options.map((d) => d.name).join(', ')}`,
        );
      const list = await m.find(ProductDetail, { where: { productId, deletedAt: IsNull() } });
      for (const d of list) await this.replaceValues(m, d.productDetailId, rows, ids);
    });
    return this.listForProduct(productId, {});
  }

  // ================================================================ single-detail CRUD (/products/:id/variants|details)
  async createOne(productId: number, input: DetailInput, user: AuthUser) {
    const [id] = await this.ds.transaction(async (m) => {
      const product = await this.lockProduct(m, productId, user);
      return this.saveDetails(
        m,
        product,
        [{ ...input, productDetailId: undefined, variantId: undefined }],
        user,
      );
    });
    await this.syncPlatform([id]);
    return this.findOne(productId, id);
  }

  async updateOne(productId: number, detailId: number, input: DetailInput, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const product = await this.lockProduct(m, productId, user);
      await this.saveDetails(m, product, [{ ...input, productDetailId: detailId }], user);
    });
    await this.syncPlatform([detailId]);
    return this.findOne(productId, detailId);
  }

  /** Chưa phát sinh đơn/kho → xoá cứng; đã phát sinh → xoá mềm (ẩn khỏi storefront, giữ lịch sử). */
  async remove(productId: number, detailId: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await this.lockProduct(m, productId, user);
      const d = await m.findOne(ProductDetail, { where: { productDetailId: detailId, productId } });
      if (!d || d.deletedAt) throw new NotFoundException('Không tìm thấy sản phẩm chi tiết');
      if (await this.isUsed(m, detailId)) {
        d.deletedAt = new Date();
        d.status = 0;
        await m.save(d);
        return { success: true, mode: 'soft' as const };
      }
      await m.delete(ProductDetail, { productDetailId: detailId });
      return { success: true, mode: 'hard' as const };
    });
  }

  private async lockProduct(m: EntityManager, productId: number, user?: AuthUser | null) {
    const [row]: ProductLockRow[] = await m.query(
      'SELECT product_id, category_id, created_by FROM products WHERE product_id = $1 FOR UPDATE',
      [productId],
    );
    if (!row) throw new NotFoundException('Không tìm thấy sản phẩm');
    if (user !== undefined) assertOwnerOrAdmin(user, row.created_by, 'sản phẩm này');
    return {
      productId: Number(row.product_id),
      categoryId: row.category_id == null ? null : Number(row.category_id),
    };
  }

  /** Best-effort: đẩy thay đổi cài đặt kho của các detail đã có item trên Platform. */
  async syncPlatform(detailIds: number[]) {
    if (!this.platformCfg.enabled) return;
    for (const id of detailIds) {
      try {
        await this.platformLinks.syncVariant(id);
      } catch (e: unknown) {
        this.logger.warn(
          `Đồng bộ item Platform cho product detail ${id} thất bại: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }

  // ================================================================ read
  /** Chuẩn hoá giá trị EAV của một detail để trả cho client. */
  formatAttributes(
    defs: AttrDef[],
    values: ProductDetailAttributeValue[] = [],
  ): FormattedAttribute[] {
    const byAttr = new Map<number, ProductDetailAttributeValue[]>();
    for (const v of values) byAttr.set(v.attributeId, [...(byAttr.get(v.attributeId) ?? []), v]);
    const out: FormattedAttribute[] = [];
    for (const [attributeId, vals] of byAttr) {
      const def = defs.find((d) => d.attributeId === attributeId);
      const attr = vals[0].attribute;
      const dataType = def?.dataType ?? attr?.dataType ?? 'TEXT';
      const optionsOf = (v: ProductDetailAttributeValue) =>
        def?.options.find((o) => o.optionId === v.optionId) ??
        (v.option
          ? { optionId: v.option.optionId, value: v.option.value, label: v.option.label }
          : null);
      const base = {
        attributeId,
        code: def?.code ?? attr?.code,
        name: def?.name ?? attr?.name,
        dataType,
        unit: def?.unit ?? attr?.unit ?? null,
        /** true = nhóm option tách SKU (kiểu SELECT). Giữ tên cũ cho FE. */
        isVariantAxis: dataType === 'SELECT',
      };
      if (dataType === 'MULTI_SELECT') {
        const opts = vals.map(optionsOf).filter(Boolean) as {
          optionId: number;
          value: string;
          label: string;
        }[];
        out.push({
          ...base,
          value: opts.map((o) => o.value),
          label: opts.map((o) => o.label).join(', '),
          optionIds: opts.map((o) => o.optionId),
        });
      } else if (dataType === 'SELECT') {
        const o = optionsOf(vals[0]);
        out.push({
          ...base,
          value: o?.value ?? null,
          label: o?.label ?? null,
          optionId: o?.optionId ?? null,
        });
      } else {
        const v = vals[0];
        const value =
          dataType === 'NUMBER'
            ? v.valueNumber == null
              ? null
              : Number(v.valueNumber)
            : dataType === 'BOOLEAN'
              ? v.valueBoolean
              : dataType === 'DATE'
                ? v.valueDate
                : v.valueText;
        out.push({ ...base, value, label: value == null ? null : String(value) });
      }
    }
    return out.sort((a, b) => Number(a.attributeId) - Number(b.attributeId));
  }

  /** Các nhóm option sản phẩm đang dùng kèm option đã chọn (để FE dựng bộ chọn Màu/Size). */
  axesOf(
    defs: AttrDef[],
    details: { attributeValues?: ProductDetailAttributeValue[] }[],
  ): ProductAxis[] {
    return defs
      .filter(isOptionAttr)
      .map((d) => {
        const used = new Set(
          details.flatMap((x) =>
            (x.attributeValues ?? [])
              .filter((v) => v.attributeId === d.attributeId)
              .map((v) => v.optionId),
          ),
        );
        return {
          attributeId: d.attributeId,
          code: d.code,
          name: d.name,
          options: d.options
            .filter((o) => used.has(o.optionId))
            .map(({ optionId, value, label }) => ({ optionId, value, label })),
        };
      })
      .filter((axis) => axis.options.length);
  }

  /** Gắn `attributes` (từng detail) và `axes` (sản phẩm) vào entity Product đã load variants.attributeValues. */
  async decorateProduct<T extends Product>(
    product: T,
    opts: { includeDeleted?: boolean } = {},
  ): Promise<T & { axes: ProductAxis[] }> {
    const defs = await this.loadDefs(this.ds.manager);
    const list = (product.variants ?? []).filter((v) => opts.includeDeleted || !v.deletedAt);
    for (const v of list)
      Object.assign(v, { attributes: this.formatAttributes(defs, v.attributeValues ?? []) });
    product.variants = list;
    return Object.assign(product, { axes: this.axesOf(defs, list) });
  }

  async listForProduct(productId: number, opts: { includeDeleted?: boolean; ids?: number[] }) {
    const [p]: { category_id: number | null }[] = await this.ds.query(
      'SELECT category_id FROM products WHERE product_id = $1',
      [productId],
    );
    if (!p) throw new NotFoundException('Không tìm thấy sản phẩm');
    const defs = await this.loadDefs(this.ds.manager);
    const list = await this.details.find({
      where: {
        productId,
        ...(opts.includeDeleted ? {} : { deletedAt: IsNull() }),
        ...(opts.ids ? { productDetailId: In(opts.ids.length ? opts.ids : [0]) } : {}),
      },
      relations: {
        prices: true,
        unit: true,
        attributeValues: { attribute: true, option: true },
      },
      order: { productDetailId: 'ASC' },
    });
    return list.map((d) => ({
      ...d,
      prices: sellPricesOnly(d.prices),
      attributes: this.formatAttributes(defs, d.attributeValues ?? []),
    }));
  }

  /** GET /products/:productId/variants (giữ dáng response cũ: page/limit/total/items + currentPrice). */
  async list(productId: number, q: ListVariantsQuery) {
    const page = Number(q.page ?? 1);
    const limit = Number(q.limit ?? 20);
    let qb = this.details
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.unit', 'unit')
      .leftJoinAndSelect('v.attributeValues', 'av')
      .leftJoinAndSelect('av.attribute', 'attr')
      .leftJoinAndSelect('av.option', 'opt')
      .where('v.productId = :productId', { productId })
      .andWhere('v.deletedAt IS NULL');
    if (q.status !== undefined) qb = qb.andWhere('v.status = :status', { status: q.status });
    if (q.search)
      qb = qb.andWhere('(v.name ILIKE :kw OR v.barcode ILIKE :kw)', { kw: `%${q.search}%` });
    const [entities, total] = await qb
      .orderBy('v.productDetailId', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    const defs = await this.loadDefs(this.ds.manager);
    // currentPrices([]) trả Map rỗng, không truy vấn.
    const prices = await this.currentPrices(
      q.withPrice === 'true' ? entities.map((e) => e.productDetailId) : [],
    );
    const items = entities.map((v) => {
      const cur = prices.get(v.productDetailId);
      return {
        ...v,
        attributes: this.formatAttributes(defs, v.attributeValues ?? []),
        ...(q.withPrice === 'true'
          ? {
              currentPrice: cur?.price ?? null,
              currentPriceType: cur?.price_type ?? null,
              currency: cur?.currency_code ?? 'VND',
            }
          : {}),
      };
    });
    return { page, limit, total, items };
  }

  async findOne(productId: number, detailId: number) {
    const d = await this.details.findOne({
      where: { productId, productDetailId: detailId },
      relations: {
        prices: true,
        unit: true,
        attributeValues: { attribute: true, option: true },
      },
    });
    if (!d) throw new NotFoundException('Không tìm thấy sản phẩm chi tiết');
    const defs = await this.loadDefs(this.ds.manager);
    const cur = (await this.currentPrices([detailId])).get(detailId);
    return {
      ...d,
      prices: sellPricesOnly(d.prices),
      attributes: this.formatAttributes(defs, d.attributeValues ?? []),
      currentPrice: cur?.price ?? null,
      currentPriceType: cur?.price_type ?? null,
      currency: cur?.currency_code ?? 'VND',
    };
  }

  /** Lịch sử giá vốn của SKU (chỉ cho người có quyền sửa sản phẩm). */
  async costPrices(productId: number, detailId: number) {
    const exists = await this.details.exists({ where: { productId, productDetailId: detailId } });
    if (!exists) throw new NotFoundException('Không tìm thấy sản phẩm chi tiết');
    return this.ds.getRepository(ProductDetailPrice).find({
      where: { productDetailId: detailId, priceType: 'cost' },
      order: { startAt: 'DESC' },
    });
  }

  /** Giá bán hiện hành: promo đang hiệu lực, nếu không thì base. */
  async currentPrices(ids: number[]) {
    const map = new Map<number, { price: number; price_type: string; currency_code: string }>();
    if (!ids.length) return map;
    const rows: CurrentPriceRow[] = await this.ds.query(
      `SELECT DISTINCT ON (p.product_detail_id) p.product_detail_id, p.price, p.price_type, p.currency_code
         FROM product_detail_prices p
        WHERE p.product_detail_id = ANY($1)
          AND p.price_type IN ('base', 'promo')
          AND p.start_at <= NOW() AND (p.end_at IS NULL OR p.end_at > NOW())
        ORDER BY p.product_detail_id, CASE p.price_type WHEN 'promo' THEN 0 WHEN 'base' THEN 1 ELSE 2 END, p.start_at DESC`,
      [ids],
    );
    for (const r of rows)
      map.set(Number(r.product_detail_id), {
        price: Number(r.price),
        price_type: r.price_type,
        currency_code: r.currency_code,
      });
    return map;
  }
}
