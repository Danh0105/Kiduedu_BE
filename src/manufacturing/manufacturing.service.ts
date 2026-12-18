import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InventoryPlatformLinksService } from 'src/inventory-platform/inventory-platform-links.service';
import { ManufacturingClient } from './manufacturing.client';
import {
  ApproveBomDto,
  BomListQueryDto,
  CreateBomDto,
  ItemQueryDto,
  RejectBomDto,
  UpdateBomDto,
} from './manufacturing.dto';

export const RD_ROLE = 'RD';
/** Danh mục gốc đánh dấu vật tư; sản phẩm thuộc danh mục này (và danh mục con) là vật tư, vẫn đăng bán được. */
export const MATERIAL_CATEGORY_NAME = 'Vật tư';

const MATERIAL_CATEGORIES = `
  WITH RECURSIVE mat AS (
    SELECT category_id FROM categories WHERE parent_category_id IS NULL AND category_name = $1
    UNION ALL
    SELECT c.category_id FROM categories c JOIN mat ON c.parent_category_id = mat.category_id
  )`;

export interface ItemView {
  variantId: number;
  productId: number;
  productName: string;
  variantName: string;
  barcode: string | null;
  unit: { code: string; name: string; allowsFraction: boolean } | null;
  isMaterial: boolean;
}

interface RemoteBom {
  id: string;
  code: string;
  revision: number;
  name: string;
  outputItemId: string;
  outputQuantity: string;
  status: string;
  createdBy: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  lines?: { lineNo: number; itemId: string; quantity: string; scrapPercent: string }[];
}

/** "12@kidoedu-be" (X-Actor-Id@app) → 12. */
export function actorUserId(actor: string | null | undefined): number | null {
  const m = /^(\d+)@/.exec(actor ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * Công thức (BOM) cho manufacturing.kidoedu.edu.vn. Dữ liệu công thức nằm ở manufacturing-services;
 * BE đổi phân loại sản phẩm (product_details) ↔ mặt hàng kho (Inventory Platform) và gắn tên người dùng.
 */
@Injectable()
export class ManufacturingService {
  constructor(
    private readonly db: DataSource,
    private readonly client: ManufacturingClient,
    private readonly links: InventoryPlatformLinksService,
  ) {}

  async items(q: ItemQueryDto) {
    const params: unknown[] = [MATERIAL_CATEGORY_NAME];
    const where = ['d.deleted_at IS NULL'];
    if (q.kind === 'material') where.push('p.category_id IN (SELECT category_id FROM mat)');
    if (q.keyword?.trim()) {
      params.push('%' + q.keyword.trim().replace(/[\\%_]/g, (c) => '\\' + c) + '%');
      where.push(
        `(p.product_name ILIKE $${params.length} OR d.name ILIKE $${params.length} OR d.barcode ILIKE $${params.length})`,
      );
    }
    const from = `FROM product_details d JOIN products p ON p.product_id = d.product_id
      LEFT JOIN product_units u ON u.unit_id = d.unit_id WHERE ${where.join(' AND ')}`;
    const [{ total }] = await this.db.query(
      `${MATERIAL_CATEGORIES} SELECT count(*)::int AS total ${from}`,
      params,
    );
    const rows = await this.db.query(
      `${MATERIAL_CATEGORIES} SELECT ${ITEM_COLUMNS} ${from}
       ORDER BY p.product_name, d.product_detail_id LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`,
      params,
    );
    return { data: rows.map(itemView), total, page: q.page, limit: q.limit };
  }

  async list(q: BomListQueryDto) {
    const page = await this.client.get<{ data: RemoteBom[]; page: unknown }>('/v1/boms', {
      status: q.status,
      code: q.code,
      cursor: q.cursor,
      limit: q.limit,
    });
    return { data: await this.present(page.data), page: page.page };
  }

  async get(id: string) {
    return this.one(await this.client.get<RemoteBom>(`/v1/boms/${enc(id)}`));
  }

  async create(dto: CreateBomDto, actor: number) {
    const body = {
      code: dto.code ?? `CT-${dto.outputVariantId}`,
      name: dto.name.trim(),
      outputItemId: await this.outputItem(dto.outputVariantId),
      outputQuantity: dto.outputQuantity,
      lines: await this.lineItems(dto.lines),
    };
    return this.one(await this.client.post<RemoteBom>('/v1/boms', body, actor));
  }

  async update(id: string, dto: UpdateBomDto, actor: number) {
    const body: Record<string, unknown> = {};
    if (dto.name !== undefined) body.name = dto.name.trim();
    if (dto.outputVariantId !== undefined)
      body.outputItemId = await this.outputItem(dto.outputVariantId);
    if (dto.outputQuantity !== undefined) body.outputQuantity = dto.outputQuantity;
    if (dto.lines !== undefined) body.lines = await this.lineItems(dto.lines);
    if (!Object.keys(body).length) throw new BadRequestException('Không có gì để sửa');
    return this.one(await this.client.patch<RemoteBom>(`/v1/boms/${enc(id)}`, body, actor));
  }

  async submit(id: string, actor: number) {
    return this.one(await this.client.post<RemoteBom>(`/v1/boms/${enc(id)}/submit`, {}, actor));
  }

  async revise(id: string, actor: number) {
    return this.one(await this.client.post<RemoteBom>(`/v1/boms/${enc(id)}/revisions`, {}, actor));
  }

  async approve(id: string, dto: ApproveBomDto, actor: number) {
    const bom = await this.client.get<RemoteBom>(`/v1/boms/${enc(id)}`);
    // Admin chỉ duyệt công thức R&D đã gửi; không kích hoạt thẳng bản nháp.
    if (bom.status !== 'PENDING_APPROVAL')
      throw new BadRequestException('Chỉ duyệt được công thức đang chờ duyệt');
    return this.one(
      await this.client.post<RemoteBom>(
        `/v1/boms/${enc(id)}/activate`,
        dto.note ? { note: dto.note } : {},
        actor,
      ),
    );
  }

  async reject(id: string, dto: RejectBomDto, actor: number) {
    return this.one(
      await this.client.post<RemoteBom>(
        `/v1/boms/${enc(id)}/reject`,
        { note: dto.note.trim() },
        actor,
      ),
    );
  }

  // ---------------- helpers ----------------

  private async outputItem(variantId: number): Promise<string> {
    await this.variants([variantId], false);
    return this.links.ensureVariant(variantId);
  }

  private async lineItems(lines: CreateBomDto['lines']) {
    const ids = lines.map((l) => l.variantId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Một vật tư bị lặp trong công thức');
    await this.variants(ids, true);
    const out: { itemId: string; quantity: string; scrapPercent?: string }[] = [];
    for (const l of lines) {
      out.push({
        itemId: await this.links.ensureVariant(l.variantId),
        quantity: l.quantity,
        ...(l.scrapPercent ? { scrapPercent: l.scrapPercent } : {}),
      });
    }
    return out;
  }

  /** Kiểm phân loại tồn tại (và là vật tư nếu materialOnly). */
  private async variants(ids: number[], materialOnly: boolean): Promise<Map<number, ItemView>> {
    const rows: any[] = await this.db.query(
      `${MATERIAL_CATEGORIES} SELECT ${ITEM_COLUMNS} FROM product_details d JOIN products p ON p.product_id = d.product_id
       LEFT JOIN product_units u ON u.unit_id = d.unit_id WHERE d.product_detail_id = ANY($2::int[]) AND d.deleted_at IS NULL`,
      [MATERIAL_CATEGORY_NAME, ids],
    );
    const map = new Map<number, ItemView>(rows.map((r) => [Number(r.variant_id), itemView(r)]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length)
      throw new BadRequestException(`Không tìm thấy phân loại sản phẩm: ${missing.join(', ')}`);
    if (materialOnly) {
      const notMaterial = ids.map((id) => map.get(id)!).filter((v) => !v.isMaterial);
      if (notMaterial.length) {
        throw new BadRequestException(
          `Chỉ dùng sản phẩm thuộc danh mục "${MATERIAL_CATEGORY_NAME}" làm vật tư: ${notMaterial.map((v) => v.productName).join(', ')}`,
        );
      }
    }
    return map;
  }

  private async one(bom: RemoteBom) {
    return (await this.present([bom]))[0];
  }

  /** Gắn thông tin sản phẩm (theo mặt hàng kho) và tên người tạo / gửi / duyệt. */
  private async present(boms: RemoteBom[]) {
    const itemIds = [
      ...new Set(boms.flatMap((b) => [b.outputItemId, ...(b.lines ?? []).map((l) => l.itemId)])),
    ];
    const variantOf = new Map<string, number>();
    if (itemIds.length) {
      const links: { local_id: string; platform_id: string }[] = await this.db.query(
        `SELECT local_id, platform_id FROM inventory_platform_links WHERE kind = 'variant' AND platform_id = ANY($1::text[])`,
        [itemIds],
      );
      for (const l of links) variantOf.set(l.platform_id, Number(l.local_id));
    }
    const variantIds = [...new Set(variantOf.values())];
    const views = new Map<number, ItemView>();
    if (variantIds.length) {
      const rows: any[] = await this.db.query(
        `${MATERIAL_CATEGORIES} SELECT ${ITEM_COLUMNS} FROM product_details d JOIN products p ON p.product_id = d.product_id
         LEFT JOIN product_units u ON u.unit_id = d.unit_id WHERE d.product_detail_id = ANY($2::int[])`,
        [MATERIAL_CATEGORY_NAME, variantIds],
      );
      for (const r of rows) views.set(Number(r.variant_id), itemView(r));
    }
    const item = (itemId: string) => {
      const v = variantOf.get(itemId);
      return (v !== undefined && views.get(v)) || null;
    };

    const userIds = [
      ...new Set(
        boms
          .flatMap((b) => [b.createdBy, b.submittedBy, b.reviewedBy].map(actorUserId))
          .filter((x): x is number => x !== null),
      ),
    ];
    const names = new Map<number, string>();
    if (userIds.length) {
      const users: { user_id: number; username: string }[] = await this.db.query(
        'SELECT user_id, username FROM users WHERE user_id = ANY($1::int[])',
        [userIds],
      );
      for (const u of users) names.set(Number(u.user_id), u.username);
    }
    const who = (actor: string | null) => {
      const id = actorUserId(actor);
      return id === null ? null : { id, name: names.get(id) ?? null };
    };

    return boms.map((b) => ({
      id: b.id,
      code: b.code,
      revision: b.revision,
      name: b.name,
      status: b.status,
      outputItemId: b.outputItemId,
      output: item(b.outputItemId),
      outputQuantity: b.outputQuantity,
      ...(b.lines
        ? {
            lines: b.lines.map((l) => ({
              lineNo: l.lineNo,
              itemId: l.itemId,
              item: item(l.itemId),
              quantity: l.quantity,
              scrapPercent: l.scrapPercent,
            })),
          }
        : {}),
      createdBy: who(b.createdBy),
      submittedBy: who(b.submittedBy),
      submittedAt: b.submittedAt,
      reviewedBy: who(b.reviewedBy),
      reviewedAt: b.reviewedAt,
      reviewNote: b.reviewNote,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    }));
  }
}

const ITEM_COLUMNS = `d.product_detail_id AS variant_id, d.name AS variant_name, d.barcode, p.product_id, p.product_name,
  u.code AS unit_code, u.name AS unit_name, u.allows_fraction,
  (p.category_id IN (SELECT category_id FROM mat)) AS is_material`;

function itemView(r: any): ItemView {
  return {
    variantId: Number(r.variant_id),
    productId: Number(r.product_id),
    productName: r.product_name,
    variantName: r.variant_name,
    barcode: r.barcode ?? null,
    unit: r.unit_code
      ? { code: r.unit_code, name: r.unit_name, allowsFraction: Boolean(r.allows_fraction) }
      : null,
    isMaterial: Boolean(r.is_material),
  };
}

const enc = (id: string) => encodeURIComponent(id);
