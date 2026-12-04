import {
  computeDiscount,
  discountOn,
  eligibleAmount,
  PromotionLike,
  PromotionLine,
  allocateDiscount,
} from './promotion-rules';

const lines: PromotionLine[] = [
  { productDetailId: 11, productId: 1, categoryId: 5, amount: 100_000 },
  { productDetailId: 12, productId: 1, categoryId: 5, amount: 50_000 },
  { productDetailId: 21, productId: 2, categoryId: 6, amount: 200_000 },
];
const base: PromotionLike = {
  type: 'ORDER',
  refId: null,
  discountType: 'percentage',
  discountValue: 10,
  startDate: '2026-01-01T00:00:00Z',
  endDate: '2027-01-01T00:00:00Z',
  isActive: true,
  quantity: null,
  usedCount: 0,
};
const now = new Date('2026-06-01T00:00:00Z');

describe('promotion rules', () => {
  it('matches by type + ref_id', () => {
    expect(eligibleAmount({ type: 'ORDER', refId: null }, lines)).toBe(350_000);
    expect(eligibleAmount({ type: 'PRODUCT', refId: 1 }, lines)).toBe(150_000);
    expect(eligibleAmount({ type: 'PRODUCT_DETAIL', refId: 12 }, lines)).toBe(50_000);
    expect(eligibleAmount({ type: 'CATEGORY', refId: 6 }, lines)).toBe(200_000);
  });

  it('caps fixed discount at the eligible amount', () => {
    expect(discountOn({ discountType: 'fixed_amount', discountValue: 80_000 }, 50_000)).toBe(
      50_000,
    );
    expect(discountOn({ discountType: 'percentage', discountValue: 10 }, 150_000)).toBe(15_000);
  });

  it('discounts only matching lines', () => {
    const r = computeDiscount({ ...base, type: 'PRODUCT_DETAIL', refId: 11 }, lines, now);
    expect(r).toEqual({ orderTotal: 350_000, eligibleTotal: 100_000, discountAmount: 10_000 });
  });

  it('rejects expired, used up, min order and non-matching', () => {
    expect(() => computeDiscount({ ...base, endDate: '2026-02-01T00:00:00Z' }, lines, now)).toThrow(
      'hết hạn',
    );
    expect(() => computeDiscount({ ...base, quantity: 3, usedCount: 3 }, lines, now)).toThrow(
      'hết lượt',
    );
    expect(() => computeDiscount({ ...base, minOrderValue: 500_000 }, lines, now)).toThrow(
      'tối thiểu',
    );
    expect(() => computeDiscount({ ...base, type: 'PRODUCT', refId: 99 }, lines, now)).toThrow(
      'không áp dụng',
    );
  });
});

describe('allocateDiscount', () => {
  const line = (productDetailId: number, amount: number) => ({
    productDetailId,
    productId: productDetailId * 10,
    categoryId: 1,
    amount,
  });

  it('splits an order discount across all lines by amount and keeps the exact total', () => {
    const parts = allocateDiscount(
      { type: 'ORDER', refId: null },
      [line(1, 100_000), line(2, 200_000), line(3, 33_333)],
      10_001,
    );
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10_001);
    expect(parts[0]).toBe(Math.floor((10_001 * 100_000) / 333_333));
  });

  it('gives the discount only to matching lines', () => {
    expect(
      allocateDiscount(
        { type: 'PRODUCT_DETAIL', refId: 2 },
        [line(1, 100_000), line(2, 50_000)],
        5_000,
      ),
    ).toEqual([0, 5_000]);
  });

  it('returns zeros when nothing is discounted', () => {
    expect(allocateDiscount({ type: 'ORDER', refId: null }, [line(1, 100)], 0)).toEqual([0]);
  });
});
