import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TAG_NAME_MAX } from './product-tags';

export interface TagRow {
  id: number;
  name: string;
  status: number;
  productCount: number;
}

const clean = (s: unknown) =>
  (typeof s === 'string' || typeof s === 'number' ? String(s) : '').replace(/\s+/g, ' ').trim();
const key = (s: string) => s.toLocaleLowerCase('vi');

/** Tách "A, B; C" thành ["A","B","C"] (bỏ trống, bỏ trùng không phân biệt hoa thường). */
export function splitTagName(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw ?? '').split(/[,;\n]/)) {
    const name = clean(part);
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    out.push(name);
  }
  return out;
}

function checkName(raw: unknown): string {
  const name = clean(raw);
  if (!name) throw new BadRequestException('Tên tag là bắt buộc');
  if (name.length > TAG_NAME_MAX)
    throw new BadRequestException(`Tên tag dài quá ${TAG_NAME_MAX} ký tự`);
  return name;
}

/** Quản lý thư viện tag Highlight: đổi tên, ẩn/hiện, xoá, gộp, tách. */
@Injectable()
export class TagsService {
  constructor(private readonly ds: DataSource) {}

  /** status: 1 (mặc định) | 0 | 'all'. */
  async list(q?: string, status?: string): Promise<TagRow[]> {
    const keyword = clean(q);
    const st = status === 'all' ? null : status === '0' ? 0 : 1;
    const rows: { id: number; name: string; status: number; product_count: string }[] =
      await this.ds.query(
        `SELECT t.id, t.name, t.status, count(pt.product_id) AS product_count
           FROM tags t LEFT JOIN product_tags pt ON pt.tag_id = t.id
          WHERE ($1::smallint IS NULL OR t.status = $1)
            AND ($2 = '' OR t.name ILIKE '%' || $2 || '%')
          GROUP BY t.id
          ORDER BY count(pt.product_id) DESC, t.name
          LIMIT 500`,
        [st, keyword],
      );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: Number(r.status),
      productCount: Number(r.product_count),
    }));
  }

  private async get(m: EntityManager, id: number): Promise<TagRow> {
    const [r]: { id: number; name: string; status: number; product_count: string }[] =
      await m.query(
        `SELECT t.id, t.name, t.status,
                (SELECT count(*) FROM product_tags pt WHERE pt.tag_id = t.id) AS product_count
           FROM tags t WHERE t.id = $1`,
        [id],
      );
    if (!r) throw new NotFoundException('Không tìm thấy tag');
    return {
      id: r.id,
      name: r.name,
      status: Number(r.status),
      productCount: Number(r.product_count),
    };
  }

  findOne(id: number) {
    return this.get(this.ds.manager, id);
  }

  /** Tạo tag (tách theo dấu phẩy nếu nhập nhiều). Tên đã có → 409. */
  async create(rawName: string, actor: number | null) {
    const names = splitTagName(String(rawName ?? ''));
    if (!names.length) throw new BadRequestException('Tên tag là bắt buộc');
    names.forEach(checkName);
    return this.ds.transaction(async (m) => {
      const dups: { name: string }[] = await m.query(
        'SELECT name FROM tags WHERE lower(name) = ANY($1::text[])',
        [names.map((n) => n.toLowerCase())],
      );
      if (dups.length)
        throw new ConflictException(`Tag đã tồn tại: ${dups.map((d) => d.name).join(', ')}`);
      const created: TagRow[] = [];
      for (const name of names) {
        const [row]: { id: number }[] = await m.query(
          'INSERT INTO tags (name, created_by, updated_by) VALUES ($1, $2, $2) RETURNING id',
          [name, actor],
        );
        created.push(await this.get(m, row.id));
      }
      return created;
    });
  }

  /** Đổi tên / ẩn-hiện. Tên trùng tag khác → 409 (dùng gộp). */
  async update(id: number, body: { name?: string; status?: number }, actor: number | null) {
    return this.ds.transaction(async (m) => {
      const tag = await this.get(m, id);
      const name = body.name === undefined ? tag.name : checkName(body.name);
      const status = body.status === undefined ? tag.status : Number(body.status) === 0 ? 0 : 1;
      if (key(name) !== key(tag.name)) {
        const [dup]: { id: number; name: string }[] = await m.query(
          'SELECT id, name FROM tags WHERE lower(name) = lower($1) AND id <> $2',
          [name, id],
        );
        if (dup)
          throw new ConflictException(`Đã có tag "${dup.name}" — hãy dùng chức năng gộp tag`);
      }
      await m.query(
        'UPDATE tags SET name = $2, status = $3, updated_by = $4, updated_at = now() WHERE id = $1',
        [id, name, status, actor],
      );
      return this.get(m, id);
    });
  }

  /** Xoá tag, gỡ khỏi mọi sản phẩm. */
  async remove(id: number) {
    return this.ds.transaction(async (m) => {
      const tag = await this.get(m, id);
      await m.query('DELETE FROM tags WHERE id = $1', [id]); // product_tags ON DELETE CASCADE
      return { success: true, removedFromProducts: tag.productCount };
    });
  }

  /** Thay tag nguồn trong từng sản phẩm bằng danh sách tag đích (giữ vị trí), rồi xoá tag nguồn. */
  private async replaceInProducts(m: EntityManager, sourceId: number, targetIds: number[]) {
    const products: { product_id: number }[] = await m.query(
      'SELECT product_id FROM product_tags WHERE tag_id = $1',
      [sourceId],
    );
    for (const { product_id } of products) {
      const rows: { tag_id: number }[] = await m.query(
        'SELECT tag_id FROM product_tags WHERE product_id = $1 ORDER BY sort_order, tag_id',
        [product_id],
      );
      const next: number[] = [];
      for (const r of rows) {
        for (const tid of r.tag_id === sourceId ? targetIds : [r.tag_id])
          if (!next.includes(tid)) next.push(tid);
      }
      await m.query('DELETE FROM product_tags WHERE product_id = $1', [product_id]);
      if (next.length)
        await m.query(
          `INSERT INTO product_tags (product_id, tag_id, sort_order)
           SELECT $1, tag_id, ord - 1 FROM unnest($2::int[]) WITH ORDINALITY AS u(tag_id, ord)`,
          [product_id, next],
        );
    }
    await m.query('DELETE FROM tags WHERE id = $1', [sourceId]);
    return products.length;
  }

  /** Gộp tag :id vào targetId (các sản phẩm đang có :id sẽ có targetId), xoá :id. */
  async merge(id: number, targetId: number) {
    if (!Number.isInteger(targetId)) throw new BadRequestException('targetId là bắt buộc');
    if (targetId === id) throw new BadRequestException('Không gộp tag vào chính nó');
    return this.ds.transaction(async (m) => {
      await this.get(m, id);
      await this.get(m, targetId);
      await m.query('UPDATE tags SET status = 1, updated_at = now() WHERE id = $1', [targetId]);
      const products = await this.replaceInProducts(m, id, [targetId]);
      return { success: true, products, target: await this.get(m, targetId) };
    });
  }

  /**
   * Tách tag thành nhiều tag. names bỏ trống → tách tên hiện tại theo dấu phẩy / chấm phẩy / xuống dòng.
   * Tên đã có trong thư viện thì dùng lại.
   */
  async split(id: number, rawNames: string[] | string | undefined | null, actor: number | null) {
    return this.ds.transaction(async (m) => {
      const tag = await this.get(m, id);
      const names =
        rawNames === undefined || rawNames === null
          ? splitTagName(tag.name)
          : Array.isArray(rawNames)
            ? splitTagName(rawNames.map((n) => clean(n)).join(','))
            : splitTagName(String(rawNames));
      names.forEach(checkName);
      if (names.length < 2) throw new BadRequestException('Cần ít nhất 2 tên để tách tag');
      const targetIds: number[] = [];
      for (const name of names) {
        if (key(name) === key(tag.name))
          throw new BadRequestException('Tên mới trùng tên tag đang tách');
        const [row]: { id: number }[] = await m.query(
          `INSERT INTO tags (name, created_by, updated_by) VALUES ($1, $2, $2)
           ON CONFLICT ((lower(name))) DO UPDATE SET status = 1, updated_at = now()
           RETURNING id`,
          [name, actor],
        );
        targetIds.push(row.id);
      }
      const products = await this.replaceInProducts(m, id, targetIds);
      const tags = await Promise.all(targetIds.map((tid) => this.get(m, tid)));
      return { success: true, products, tags };
    });
  }
}
