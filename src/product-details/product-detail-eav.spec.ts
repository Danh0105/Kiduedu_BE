import { BadRequestException } from '@nestjs/common';
import {
  AttrDef,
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
  options: [],
};
const tags: AttrDef = {
  ...color,
  attributeId: 4,
  code: 'tags',
  name: 'Nhãn',
  dataType: 'MULTI_SELECT',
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

  it('has no required attributes: one option group is enough', () => {
    expect(normalizeAttributeValues(defs, [{ code: 'color', value: 'red' }])).toHaveLength(1);
    expect(normalizeAttributeValues(defs, [])).toHaveLength(0);
  });

  it('rejects unknown option, duplicate attribute and bad number', () => {
    expect(() => normalizeAttributeValues(defs, [{ code: 'color', value: 'green' }])).toThrow(
      BadRequestException,
    );
    expect(() =>
      normalizeAttributeValues(defs, [
        { code: 'color', value: 'red' },
        { attributeId: 1, optionId: 12 },
      ]),
    ).toThrow(BadRequestException);
    expect(() => normalizeAttributeValues(defs, [{ code: 'weight', value: 'abc' }])).toThrow(
      BadRequestException,
    );
  });

  it('builds name in sent order and an order-independent signature from SELECT options only', () => {
    const rows = normalizeAttributeValues(defs, [
      { code: 'size', value: 'l' },
      { code: 'color', value: 'blue' },
      { code: 'weight', value: 5 },
      { code: 'tags', optionIds: [41] },
    ]);
    expect(buildDetailName(defs, rows)).toBe('L / Xanh');
    const again = normalizeAttributeValues(defs, [
      { code: 'color', value: 'blue' },
      { code: 'size', value: 'l' },
    ]);
    expect(axisSignature(defs, rows)).toBe('1:12|2:22');
    expect(axisSignature(defs, rows)).toBe(axisSignature(defs, again));
  });

  it('signature differs when option groups differ, null without options', () => {
    const colorOnly = normalizeAttributeValues(defs, [{ code: 'color', value: 'blue' }]);
    const both = normalizeAttributeValues(defs, [
      { code: 'color', value: 'blue' },
      { code: 'size', value: 'm' },
    ]);
    expect(axisSignature(defs, colorOnly)).not.toBe(axisSignature(defs, both));
    expect(
      axisSignature(defs, normalizeAttributeValues(defs, [{ code: 'weight', value: 1 }])),
    ).toBeNull();
    expect(buildDetailName(defs, [])).toBeNull();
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
      cartesian<number | string>([
        [1, 2],
        ['a', 'b', 'c'],
      ]),
    ).toHaveLength(6);
  });
});
