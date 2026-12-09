import { monthRange } from './sales.service';

describe('monthRange', () => {
  it('trả khoảng [đầu tháng, đầu tháng sau) theo giờ VN', () => {
    expect(monthRange('2026-12')).toEqual({
      month: '2026-12',
      from: '2026-12-01 00:00:00+07',
      to: '2027-01-01 00:00:00+07',
    });
    expect(monthRange('2026-02').to).toBe('2026-03-01 00:00:00+07');
  });
  it('mặc định là tháng hiện tại', () => {
    expect(monthRange().month).toMatch(/^\d{4}-\d{2}$/);
  });
});
