/** Hàm thuần cho cây danh mục (test được không cần DB). */
export interface CategoryNodeRow {
  categoryId: number;
  parentCategoryId: number | null;
  sortOrder: number;
  categoryName: string;
}

export type CategoryNode<T extends CategoryNodeRow> = T & { children: CategoryNode<T>[] };

const bySort = (a: CategoryNodeRow, b: CategoryNodeRow) =>
  a.sortOrder - b.sortOrder ||
  a.categoryName.localeCompare(b.categoryName, 'vi') ||
  a.categoryId - b.categoryId;

/** Danh sách phẳng → cây lồng nhau, mỗi cấp xếp theo sort_order rồi tên. Cha không tồn tại → coi là gốc. */
export function buildTree<T extends CategoryNodeRow>(rows: T[]): CategoryNode<T>[] {
  const nodes = new Map<number, CategoryNode<T>>(
    rows.map((r) => [r.categoryId, { ...r, children: [] as CategoryNode<T>[] }]),
  );
  const roots: CategoryNode<T>[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentCategoryId == null ? undefined : nodes.get(node.parentCategoryId);
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: CategoryNode<T>[]) => {
    list.sort(bySort);
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

/** true nếu đặt `id` làm con của `newParentId` tạo vòng (cha mới là chính nó hoặc con cháu của nó). */
export function createsCycle(
  parentOf: Map<number, number | null>,
  id: number,
  newParentId: number | null,
): boolean {
  const seen = new Set<number>();
  for (let cur = newParentId; cur != null; cur = parentOf.get(cur) ?? null) {
    if (cur === id || seen.has(cur)) return true;
    seen.add(cur);
  }
  return false;
}

/** Map categoryId → [categoryId, cha, ông, …] cho các danh mục cho trước. */
export async function loadAncestorIds(
  db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  categoryIds: number[],
): Promise<Map<number, number[]>> {
  const ids = [...new Set(categoryIds.filter((id) => Number.isInteger(id)))];
  if (!ids.length) return new Map();
  const rows = (await db.query(
    `WITH RECURSIVE up AS (
       SELECT c.category_id, c.parent_category_id FROM categories c WHERE c.category_id = ANY($1)
       UNION
       SELECT c.category_id, c.parent_category_id FROM categories c JOIN up ON c.category_id = up.parent_category_id
     ) SELECT category_id AS id, parent_category_id AS parent FROM up`,
    [ids],
  )) as { id: number; parent: number | null }[];
  const parentOf = new Map(
    rows.map((r) => [Number(r.id), r.parent == null ? null : Number(r.parent)]),
  );
  return new Map(
    ids.map((id) => {
      const chain: number[] = [];
      for (
        let cur: number | null = id;
        cur != null && !chain.includes(cur);
        cur = parentOf.get(cur) ?? null
      )
        chain.push(cur);
      return [id, chain];
    }),
  );
}

/** SQL: id của danh mục $n và toàn bộ con cháu (dùng trong `IN (...)`). */
export const subtreeIdsSql = (param: string) => `WITH RECURSIVE cat_subtree AS (
    SELECT c.category_id FROM categories c WHERE c.category_id = ${param}
    UNION
    SELECT c.category_id FROM categories c JOIN cat_subtree t ON c.parent_category_id = t.category_id
  ) SELECT category_id FROM cat_subtree`;
