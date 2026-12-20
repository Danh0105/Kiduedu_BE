/** Loại khuyến mãi: ref_id trỏ tới bảng tương ứng; ORDER = giảm cả đơn (ref_id NULL). */
export const PROMOTION_TYPES = ['ORDER', 'PRODUCT', 'PRODUCT_DETAIL', 'CATEGORY'] as const;
export type PromotionType = (typeof PROMOTION_TYPES)[number];

export interface PromotionLike {
  type: PromotionType;
  refId: number | null;
  discountType: 'percentage' | 'fixed_amount';
  discountValue: number | string;
  startDate: Date | string;
  endDate: Date | string;
  isActive: boolean;
  quantity?: number | null;
  usedCount?: number | null;
  minOrderValue?: number | string | null;
}

/** Một dòng hàng để xét khuyến mãi: SKU + sản phẩm + danh mục + thành tiền. */
export interface PromotionLine {
  productDetailId: number;
  productId: number;
  categoryId: number | null;
  /** Danh mục của dòng hàng và mọi danh mục cha của nó (KM theo danh mục áp cho cả nhánh con). */
  categoryIds?: number[];
  amount: number;
}

export function lineMatches(promo: Pick<PromotionLike, 'type' | 'refId'>, line: PromotionLine) {
  const ref = Number(promo.refId);
  switch (promo.type) {
    case 'ORDER':
      return true;
    case 'PRODUCT_DETAIL':
      return line.productDetailId === ref;
    case 'PRODUCT':
      return line.productId === ref;
    case 'CATEGORY':
      return line.categoryIds ? line.categoryIds.includes(ref) : line.categoryId === ref;
    default:
      return false;
  }
}

/** Tổng tiền các dòng được giảm. */
export function eligibleAmount(
  promo: Pick<PromotionLike, 'type' | 'refId'>,
  lines: PromotionLine[],
) {
  return lines
    .filter((line) => lineMatches(promo, line))
    .reduce((sum, line) => sum + line.amount, 0);
}

/** Số tiền giảm trên phần được áp dụng (không vượt phần đó). */
export function discountOn(
  promo: Pick<PromotionLike, 'discountType' | 'discountValue'>,
  base: number,
) {
  if (base <= 0) return 0;
  const value = Number(promo.discountValue);
  const raw = promo.discountType === 'percentage' ? Math.floor((base * value) / 100) : value;
  return Math.max(0, Math.min(raw, base));
}

/** Lý do không dùng được (null = dùng được). */
export function unusableReason(promo: PromotionLike, orderTotal: number, now = new Date()) {
  if (!promo.isActive) return 'Khuyến mãi đang tắt';
  if (now < new Date(promo.startDate)) return 'Khuyến mãi chưa bắt đầu';
  if (now > new Date(promo.endDate)) return 'Khuyến mãi đã hết hạn';
  if (promo.quantity != null && Number(promo.usedCount ?? 0) >= Number(promo.quantity))
    return 'Khuyến mãi đã hết lượt sử dụng';
  if (promo.minOrderValue != null && orderTotal < Number(promo.minOrderValue))
    return `Đơn hàng tối thiểu ${Number(promo.minOrderValue).toLocaleString('vi-VN')}₫`;
  return null;
}

/**
 * Chia số tiền giảm cho các dòng được áp dụng theo tỉ lệ thành tiền; dòng áp dụng cuối nhận phần dư
 * để tổng khớp đúng discount. Dòng không áp dụng nhận 0.
 */
export function allocateDiscount(
  promo: Pick<PromotionLike, 'type' | 'refId'>,
  lines: PromotionLine[],
  discount: number,
): number[] {
  const eligible = lines.map((line) => lineMatches(promo, line));
  const base = lines.reduce((sum, line, i) => sum + (eligible[i] ? line.amount : 0), 0);
  const last = eligible.lastIndexOf(true);
  if (discount <= 0 || base <= 0 || last < 0) return lines.map(() => 0);

  let given = 0;
  return lines.map((line, i) => {
    if (!eligible[i]) return 0;
    if (i === last) return discount - given;
    const share = Math.floor((discount * line.amount) / base);
    given += share;
    return share;
  });
}

/** Tính giảm giá cho một đơn; ném lỗi (message tiếng Việt) nếu không áp dụng được. */
export function computeDiscount(promo: PromotionLike, lines: PromotionLine[], now = new Date()) {
  const orderTotal = lines.reduce((sum, line) => sum + line.amount, 0);
  const reason = unusableReason(promo, orderTotal, now);
  if (reason) throw new Error(reason);
  const eligible = eligibleAmount(promo, lines);
  if (eligible <= 0) throw new Error('Khuyến mãi không áp dụng cho sản phẩm trong đơn');
  return { orderTotal, eligibleTotal: eligible, discountAmount: discountOn(promo, eligible) };
}
