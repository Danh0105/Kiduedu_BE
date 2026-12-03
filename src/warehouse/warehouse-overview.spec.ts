import { BadRequestException } from '@nestjs/common';
import { businessToday, overviewRange, overviewWarehouse } from './warehouse-overview.service';

describe('warehouse overview params', () => {
  const now = new Date('2026-12-03T18:30:00Z'); // 01:30 on 04/12 in UTC+7

  it('uses the business day in UTC+7', () => {
    expect(businessToday(now)).toBe('2026-12-04');
  });

  it('defaults to the last 30 days, inclusive', () => {
    expect(overviewRange({}, now)).toEqual({ from: '2026-11-05', to: '2026-12-04' });
  });

  it('rejects bad or reversed ranges', () => {
    expect(() => overviewRange({ from: '2026-12-05', to: '2026-12-01' })).toThrow(
      BadRequestException,
    );
    expect(() => overviewRange({ from: '01/12/2026', to: '2026-12-01' })).toThrow(
      BadRequestException,
    );
    expect(() => overviewRange({ from: '2024-01-01', to: '2026-12-01' })).toThrow(
      BadRequestException,
    );
  });

  it('parses warehouseId', () => {
    expect(overviewWarehouse(undefined)).toBeNull();
    expect(overviewWarehouse('')).toBeNull();
    expect(overviewWarehouse('3')).toBe(3);
    expect(() => overviewWarehouse('abc')).toThrow(BadRequestException);
  });
});
