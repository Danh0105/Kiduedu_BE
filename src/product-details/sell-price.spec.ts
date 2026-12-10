import { attachSellPrices, currentBasePrice, currentSellPrice } from './sell-price';

describe('sell price', () => {
  const now = new Date('2026-12-09T00:00:00Z');
  const prices = [
    { priceType: 'cost', price: '50', startAt: null, endAt: null },
    { priceType: 'base', price: '100', startAt: '2026-01-01', endAt: null },
    { priceType: 'promo', price: '80', startAt: '2026-12-01', endAt: '2026-12-31' },
    { priceType: 'promo', price: '10', startAt: '2027-01-01', endAt: null },
  ];

  it('picks the active promo, else base, never cost', () => {
    expect(currentSellPrice(prices, now)).toBe(80);
    expect(currentSellPrice(prices, new Date('2027-02-01'))).toBe(10);
    expect(currentSellPrice(prices.slice(0, 2), now)).toBe(100);
    expect(currentSellPrice([prices[0]], now)).toBeUndefined();
    expect(currentBasePrice(prices, now)).toBe(100);
  });

  it('attaches price and basePrice to variants with loaded prices', () => {
    const variants: { prices?: typeof prices; price?: number | null; basePrice?: number | null }[] =
      [{ prices }, {}];
    attachSellPrices(variants, now);
    expect(variants[0]).toMatchObject({ price: 80, basePrice: 100 });
    expect(variants[1].price).toBeUndefined();
  });
});
