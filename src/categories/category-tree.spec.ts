import { jest } from '@jest/globals';
import { buildTree, createsCycle, loadAncestorIds } from './category-tree';
import { lineMatches } from 'src/promotions/promotion-rules';

const row = (
  categoryId: number,
  parentCategoryId: number | null,
  sortOrder: number,
  categoryName: string,
) => ({
  categoryId,
  parentCategoryId,
  sortOrder,
  categoryName,
});

describe('category-tree', () => {
  it('builds nested tree sorted by sort_order then name; orphans become roots', () => {
    const tree = buildTree([
      row(1, null, 1, 'Đồ chơi'),
      row(2, null, 0, 'Sách'),
      row(3, 1, 0, 'Lego'),
      row(4, 1, 0, 'Búp bê'),
      row(5, 3, 0, 'Lego City'),
      row(6, 99, 5, 'Mồ côi'),
    ]);
    expect(tree.map((n) => n.categoryId)).toEqual([2, 1, 6]);
    expect(tree[1].children.map((n) => n.categoryName)).toEqual(['Búp bê', 'Lego']);
    expect(tree[1].children[1].children[0].categoryId).toBe(5);
  });

  it('detects cycles when moving under itself or a descendant', () => {
    const parentOf = new Map<number, number | null>([
      [1, null],
      [3, 1],
      [5, 3],
      [2, null],
    ]);
    expect(createsCycle(parentOf, 1, 1)).toBe(true);
    expect(createsCycle(parentOf, 1, 5)).toBe(true);
    expect(createsCycle(parentOf, 5, 2)).toBe(false);
    expect(createsCycle(parentOf, 3, null)).toBe(false);
  });

  it('loads ancestor chains from a single query', async () => {
    const db = {
      query: jest.fn<(sql: string, params?: unknown[]) => Promise<{ id: number; parent: number | null }[]>>().mockResolvedValue([
        { id: 5, parent: 3 },
        { id: 3, parent: 1 },
        { id: 1, parent: null },
        { id: 2, parent: null },
      ]),
    };
    const map = await loadAncestorIds(db, [5, 2, 5, NaN]);
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(map.get(5)).toEqual([5, 3, 1]);
    expect(map.get(2)).toEqual([2]);
    expect(await loadAncestorIds(db, [])).toEqual(new Map());
  });

  it('CATEGORY promotion matches products in child categories', () => {
    const line = {
      productDetailId: 1,
      productId: 1,
      categoryId: 5,
      categoryIds: [5, 3, 1],
      amount: 100,
    };
    expect(lineMatches({ type: 'CATEGORY', refId: 1 }, line)).toBe(true);
    expect(lineMatches({ type: 'CATEGORY', refId: 2 }, line)).toBe(false);
    expect(lineMatches({ type: 'CATEGORY', refId: 5 }, { ...line, categoryIds: undefined })).toBe(
      true,
    );
  });
});
