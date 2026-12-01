import { BadRequestException } from '@nestjs/common';
import {
  AttrDef,
  assertAxisDefs,
  axisSignature,
  buildDetailName,
  cartesian,
  findDuplicateSignatures,
  normalizeAttributeValues,
} from './product-detail-eav';

const color: AttrDef = {
  attributeId: 1,
  code: 'color',
  name: 'Màu',
  dataType: 'SELECT',
  unit: null,
  isVariantAxis: true,
  isRequired: true,
  isFilterable: true,
  sortOrder: 0,
  groupName: null,
  options: [
    { optionId: 11, value: 'red', label: 'Đỏ', status: 1 },
    { optionId: 12, value: 'blue', label: 'Xanh', status: 1 },
  ],
};
const size: AttrDef = {
  ...color,
  attributeId: 2,
  code: 'size',
  name: 'Size',
  sortOrder: 1,
  options: [
    { optionId: 21, value: 'm', label: 'M', status: 1 },
    { optionId: 22, value: 'l', label: 'L', status: 1 },
  ],
};
const weight: AttrDef = {
  ...color,
  attributeId: 3,
  code: 'weight',
  name: 'Khối lượng',
  dataType: 'NUMBER',
  unit: 'g',
  isVariantAxis: false,
  isRequired: false,
  options: [],
};
const tags: AttrDef = {
  ...color,
  attributeId: 4,
  code: 'tags',
  name: 'Nhãn',
  dataType: 'MULTI_SELECT',
  isVariantAxis: false,
  isRequired: false,
  options: [
    { optionId: 41, value: 'a', label: 'A', status: 1 },
    { optionId: 42, value: 'b', label: 'B', status: 1 },
  ],
};
const defs = [color, size, weight, tags];

describe('product-detail-eav', () => {
  it('normalizes select by code/value and number', () => {
    const rows = normalizeAttributeValues(defs, [
      { code: 'color', value: 'red' },
      { attributeId: 2, optionId: 22 },
      { code: 'weight', value: '250' },
      { code: 'tags', optionIds: [41, 42] },
    ]);
    expect(rows.find((r) => r.attributeId === 1)?.optionId).toBe(11);
    expect(rows.find((r) => r.attributeId === 2)?.optionId).toBe(22);
    expect(Number(rows.find((r) => r.attributeId === 3)?.valueNumber)).toBe(250);
    expect(rows.filter((r) => r.attributeId === 4)).toHaveLength(2);
  });

  it('rejects missing required axis, unknown option and bad number', () => {
    expect(() => normalizeAttributeValues(defs, [{ code: 'color', value: 'red' }])).toThrow(
      BadRequestException,
    );
    expect(() =>
      normalizeAttributeValues(defs, [
        { code: 'color', value: 'green' },
        { code: 'size', value: 'm' },
      ]),
    ).toThrow(BadRequestException);
    expect(() =>
      normalizeAttributeValues(defs, [
        { code: 'color', value: 'red' },
        { code: 'size', value: 'm' },
        { code: 'weight', value: 'abc' },
      ]),
    ).toThrow(BadRequestException);
  });

  it('partial mode skips required check', () => {
    expect(
      normalizeAttributeValues(defs, [{ code: 'weight', value: 1 }], { partial: true }),
    ).toHaveLength(1);
  });

  it('builds name and signature from axes only', () => {
    const rows = normalizeAttributeValues(defs, [
      { code: 'size', value: 'l' },
      { code: 'color', value: 'blue' },
      { code: 'weight', value: 5 },
    ]);
    expect(buildDetailName(defs, rows)).toBe('Xanh / L');
    const again = normalizeAttributeValues(defs, [
      { code: 'color', value: 'blue' },
      { code: 'size', value: 'l' },
    ]);
    expect(axisSignature(defs, rows)).toBe(axisSignature(defs, again));
  });

  it('finds duplicates and builds cartesian product', () => {
    expect(
      findDuplicateSignatures([
        { id: 1, signature: 'x' },
        { id: 2, signature: 'x' },
        { id: 3, signature: 'y' },
      ]),
    ).toEqual([[1, 2]]);
    expect(
      cartesian([
        [1, 2],
        ['a', 'b', 'c'],
      ]),
    ).toHaveLength(6);
  });

  it('axis must be SELECT', () => {
    expect(() => assertAxisDefs([{ ...weight, isVariantAxis: true }])).toThrow();
    expect(() => assertAxisDefs(defs)).not.toThrow();
  });
});
