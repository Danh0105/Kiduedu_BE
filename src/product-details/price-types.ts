/** Loại giá trong product_detail_prices. 'cost' = giá vốn, chỉ dùng nội bộ (báo cáo lợi nhuận). */
export const SELL_PRICE_TYPES = ['base', 'promo'] as const;
export const PRICE_TYPES = [...SELL_PRICE_TYPES, 'cost'] as const;

/** Bỏ giá vốn khỏi dữ liệu trả cho API công khai. */
export function sellPricesOnly<T extends { priceType: string }>(prices: T[] | undefined): T[] {
  return (prices ?? []).filter((price) => price.priceType !== 'cost');
}
