type PriceRow = {
  priceType: string;
  price: number | string;
  startAt?: Date | string | null;
  endAt?: Date | string | null;
};

const active = (p: PriceRow, now: Date) =>
  (!p.startAt || new Date(p.startAt) <= now) && (!p.endAt || new Date(p.endAt) > now);

/** Giá bán hiện hành của SKU: promo đang hiệu lực, không có thì base. Không bao giờ dùng giá vốn. */
export function currentSellPrice(prices: PriceRow[] | undefined, now = new Date()) {
  const list = (prices ?? []).filter(
    (p) => (p.priceType === 'promo' || p.priceType === 'base') && active(p, now),
  );
  const pick =
    list.find((p) => p.priceType === 'promo') ?? list.find((p) => p.priceType === 'base');
  return pick ? Number(pick.price) : undefined;
}

/** Giá gốc (base) đang hiệu lực — để hiện giá gạch ngang khi có khuyến mãi. */
export function currentBasePrice(prices: PriceRow[] | undefined, now = new Date()) {
  const base = (prices ?? []).find((p) => p.priceType === 'base' && active(p, now));
  return base ? Number(base.price) : undefined;
}

/**
 * Gắn price (giá bán hiện hành, đúng giá checkout sẽ tính) và basePrice vào từng SKU đã load prices,
 * để FE không phải tự chọn giá từ danh sách prices.
 */
export function attachSellPrices(
  variants:
    | { prices?: PriceRow[] | null; price?: number | null; basePrice?: number | null }[]
    | null
    | undefined,
  now = new Date(),
) {
  for (const v of variants ?? []) {
    if (!v.prices) continue;
    v.price = currentSellPrice(v.prices, now) ?? null;
    v.basePrice = currentBasePrice(v.prices, now) ?? null;
  }
}
