import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Tag (Highlight) trả cho client. */
export interface TagView {
  id: number;
  name: string;
}

export const TAG_NAME_MAX = 100;
export const TAGS_PER_PRODUCT_MAX = 20;

const clean = (s: unknown) =>
  (typeof s === 'string' || typeof s === 'number' ? String(s) : '').replace(/\s+/g, ' ').trim();

/**
 * Danh sách tên tag từ body (mảng hoặc chuỗi JSON của FormData). undefined = không đổi tag.
 * Bỏ trống, bỏ trùng (không phân biệt hoa thường), giữ thứ tự.
 */
export function parseTagNames(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = raw.trim() ? JSON.parse(raw) : [];
    } catch {
      throw new BadRequestException('tags phải là mảng JSON tên tag');
    }
  }
  if (!Array.isArray(list)) throw new BadRequestException('tags phải là mảng tên tag');
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of list) {
    const name = clean(item && typeof item === 'object' ? (item as { name?: unknown }).name : item);
    if (!name) continue;
    if (name.length > TAG_NAME_MAX)
      throw new BadRequestException(`Tag "${name.slice(0, 30)}…" dài quá ${TAG_NAME_MAX} ký tự`);
    const key = name.toLocaleLowerCase('vi');
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  if (names.length > TAGS_PER_PRODUCT_MAX)
    throw new BadRequestException(`Tối đa ${TAGS_PER_PRODUCT_MAX} tag cho một sản phẩm`);
  return names;
}

/** Tag của các sản phẩm, theo sort_order. */
export async function loadProductTags(
  m: EntityManager,
  productIds: number[],
): Promise<Map<number, TagView[]>> {
  const out = new Map<number, TagView[]>();
  const ids = [...new Set(productIds.filter((id) => Number.isInteger(id)))];
  if (!ids.length) return out;
  const rows: { product_id: number; id: number; name: string }[] = await m.query(
    `SELECT pt.product_id, t.id, t.name
       FROM product_tags pt JOIN tags t ON t.id = pt.tag_id
      WHERE pt.product_id = ANY($1::int[]) AND t.status = 1
      ORDER BY pt.product_id, pt.sort_order, t.id`,
    [ids],
  );
  for (const id of ids) out.set(id, []);
  for (const r of rows) out.get(r.product_id)?.push({ id: r.id, name: r.name });
  return out;
}

/** Gắn đúng danh sách tag cho sản phẩm; tên chưa có trong thư viện thì thêm vào (để dùng lại). */
export async function setProductTags(
  m: EntityManager,
  productId: number,
  names: string[],
  actor: number | null,
) {
  const ids: number[] = [];
  for (const name of names) {
    const [row]: { id: number }[] = await m.query(
      `INSERT INTO tags (name, created_by, updated_by) VALUES ($1, $2, $2)
       ON CONFLICT ((lower(name))) DO UPDATE SET status = 1, updated_at = now()
       RETURNING id`,
      [name, actor],
    );
    ids.push(row.id);
  }
  await m.query('DELETE FROM product_tags WHERE product_id = $1', [productId]);
  if (ids.length)
    await m.query(
      `INSERT INTO product_tags (product_id, tag_id, sort_order)
       SELECT $1, tag_id, ord - 1 FROM unnest($2::int[]) WITH ORDINALITY AS u(tag_id, ord)`,
      [productId, ids],
    );
}
