import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import slugify from 'slugify';
import { DataSource } from 'typeorm';
import {
  CreateMaterialProposalDto,
  ProposalListQueryDto,
  ReviewProposalDto,
} from './manufacturing.dto';
import { MATERIAL_CATEGORY_NAME } from './manufacturing.service';

interface ProposalRow {
  id: number;
  status: string;
  name: string;
  specification: string | null;
  image: string | null;
  reason: string;
  reference_url: string | null;
  supplier_reference: string | null;
  review_note: string | null;
  product_id: number;
  product_detail_id: number;
  proposed_by: number;
  proposed_by_name: string | null;
  reviewed_by: number | null;
  reviewed_by_name: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  unit_id: number;
  unit_code: string | null;
  unit_name: string | null;
}

const SELECT_PROPOSAL = `SELECT mp.*, pu.code AS unit_code, pu.name AS unit_name,
    up.username AS proposed_by_name, ur.username AS reviewed_by_name
  FROM material_proposals mp
  LEFT JOIN product_units pu ON pu.unit_id = mp.unit_id
  LEFT JOIN users up ON up.user_id = mp.proposed_by
  LEFT JOIN users ur ON ur.user_id = mp.reviewed_by`;

function view(r: ProposalRow) {
  return {
    id: Number(r.id),
    status: r.status,
    name: r.name,
    unit: { unitId: Number(r.unit_id), code: r.unit_code, name: r.unit_name },
    specification: r.specification,
    image: r.image,
    reason: r.reason,
    referenceUrl: r.reference_url,
    supplierReference: r.supplier_reference,
    productId: Number(r.product_id),
    variantId: Number(r.product_detail_id),
    reviewNote: r.review_note,
    proposedBy: { id: Number(r.proposed_by), name: r.proposed_by_name },
    reviewedBy: r.reviewed_by ? { id: Number(r.reviewed_by), name: r.reviewed_by_name } : null,
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at,
  };
}

/**
 * Đề xuất vật tư mới của R&D. Tạo đề xuất = tạo luôn sản phẩm ẨN (status 0) trong danh mục gốc "Vật tư"
 * + một phân loại, để vật tư dùng được ngay trong công thức nháp. Công thức chỉ gửi duyệt được khi
 * mọi vật tư đề xuất trong đó đã được ADMIN duyệt (assertApproved).
 */
@Injectable()
export class MaterialProposalsService {
  constructor(private readonly db: DataSource) {}

  async create(dto: CreateMaterialProposalDto, image: string | null, actor: number) {
    const name = dto.name.trim();
    return this.db.transaction(async (m) => {
      const [category]: { category_id: number }[] = await m.query(
        'SELECT category_id FROM categories WHERE parent_category_id IS NULL AND category_name = $1 ORDER BY category_id LIMIT 1',
        [MATERIAL_CATEGORY_NAME],
      );
      if (!category) throw new ConflictException(`Chưa có danh mục "${MATERIAL_CATEGORY_NAME}"`);
      const [unit]: unknown[] = await m.query('SELECT 1 FROM product_units WHERE unit_id = $1', [
        dto.unitId,
      ]);
      if (!unit) throw new BadRequestException(`Đơn vị tính ${dto.unitId} không tồn tại`);

      const slug = `${slugify(name, { lower: true, strict: true, locale: 'vi' }) || 'vat-tu'}-${randomBytes(3).toString('hex')}`;
      const [product]: { product_id: number }[] = await m.query(
        `INSERT INTO products (product_name, slug, status, category_id, image, short_description, created_by)
         VALUES ($1, $2, 0, $3, $4, $5, $6) RETURNING product_id`,
        [name, slug, category.category_id, image, dto.specification?.trim() || null, actor],
      );
      const [detail]: { product_detail_id: number }[] = await m.query(
        `INSERT INTO product_details (product_id, name, status, specs, unit_id, tracking_type, allocation_strategy, require_expiry)
         VALUES ($1, $2, 1, '{}'::jsonb, $3, 'BATCH', 'FIFO', false) RETURNING product_detail_id`,
        [product.product_id, name, dto.unitId],
      );
      const [row]: { id: number }[] = await m.query(
        `INSERT INTO material_proposals (name, unit_id, specification, image, reason, reference_url, supplier_reference,
           product_id, product_detail_id, proposed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [
          name,
          dto.unitId,
          dto.specification?.trim() || null,
          image,
          dto.reason.trim(),
          dto.referenceUrl?.trim() || null,
          dto.supplierReference?.trim() || null,
          product.product_id,
          detail.product_detail_id,
          actor,
        ],
      );
      return this.get(row.id, m);
    });
  }

  async list(q: ProposalListQueryDto, actor: number) {
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.status) {
      params.push(q.status);
      where.push(`mp.status = $${params.length}`);
    }
    if (q.mine) {
      params.push(actor);
      where.push(`mp.proposed_by = $${params.length}`);
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [{ total }]: { total: number }[] = await this.db.query(
      `SELECT count(*)::int AS total FROM material_proposals mp ${filter}`,
      params,
    );
    const rows: ProposalRow[] = await this.db.query(
      `${SELECT_PROPOSAL} ${filter} ORDER BY mp.id DESC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`,
      params,
    );
    return { data: rows.map(view), total, page: q.page, limit: q.limit };
  }

  async get(id: number, m: Pick<DataSource, 'query'> = this.db) {
    const [row]: ProposalRow[] = await m.query(`${SELECT_PROPOSAL} WHERE mp.id = $1`, [id]);
    if (!row) throw new NotFoundException('Không tìm thấy đề xuất vật tư');
    return view(row);
  }

  /** Duyệt: vật tư dùng được trong công thức gửi duyệt. Sản phẩm vẫn ẩn (ADMIN bật hiển thị nếu muốn bán). */
  approve(id: number, dto: ReviewProposalDto, actor: number) {
    return this.review(id, 'APPROVED', dto.note?.trim() || null, actor);
  }

  reject(id: number, note: string, actor: number) {
    return this.review(id, 'REJECTED', note.trim(), actor);
  }

  /** Vật tư đề xuất chưa được duyệt trong danh sách phân loại → 409 MATERIAL_NOT_APPROVED. */
  async assertApproved(variantIds: number[]) {
    if (!variantIds.length) return;
    const rows: { product_detail_id: number; name: string; status: string }[] = await this.db.query(
      `SELECT product_detail_id, name, status FROM material_proposals
        WHERE product_detail_id = ANY($1::int[]) AND status <> 'APPROVED' ORDER BY id`,
      [variantIds],
    );
    if (rows.length) {
      throw new ConflictException({
        statusCode: 409,
        code: 'MATERIAL_NOT_APPROVED',
        message: 'Công thức có vật tư đề xuất chưa được duyệt',
        details: rows.map((r) => ({
          variantId: Number(r.product_detail_id),
          name: r.name,
          status: r.status,
        })),
      });
    }
  }

  private async review(
    id: number,
    status: 'APPROVED' | 'REJECTED',
    note: string | null,
    actor: number,
  ) {
    // Bọc UPDATE trong CTE: TypeORM trả [rows, count] cho UPDATE thô, còn SELECT thì trả rows.
    const updated: unknown[] = await this.db.query(
      `WITH u AS (UPDATE material_proposals SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'PENDING' RETURNING id) SELECT id FROM u`,
      [id, status, note, actor],
    );
    if (!updated.length) {
      await this.get(id); // 404 nếu không có
      throw new ConflictException('Chỉ duyệt / trả lại được đề xuất đang chờ duyệt');
    }
    return this.get(id);
  }
}
