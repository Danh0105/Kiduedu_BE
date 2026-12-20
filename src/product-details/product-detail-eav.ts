import { BadRequestException } from '@nestjs/common';
import type { AttributeDataType } from 'src/products/entities/attribute.entity';

/**
 * Định nghĩa thuộc tính dùng chung (attributes ⋈ attribute_options).
 * Thuộc tính kiểu SELECT gắn trên SKU = nhóm option tách SKU (Màu, Size…); tổ hợp các option đó không được trùng trong một sản phẩm.
 */
export interface AttrDef {
  attributeId: number;
  code: string;
  name: string;
  dataType: AttributeDataType;
  unit: string | null;
  options: { optionId: number; value: string; label: string; status: number }[];
}

/** Giá trị thuộc tính client gửi lên cho một product detail. */
export interface AttrInput {
  attributeId?: number | string | null;
  code?: string;
  optionId?: number | string | null;
  optionIds?: (number | string)[] | null;
  value?: unknown;
}

/** Một dòng product_detail_attribute_values (chưa gắn product_detail_id). */
export interface ValueRow {
  attributeId: number;
  optionId: number | null;
  valueText: string | null;
  valueNumber: string | null;
  valueBoolean: boolean | null;
  valueDate: string | null;
}

const bad = (message: string, details?: Record<string, unknown>) =>
  new BadRequestException({
    statusCode: 400,
    code: 'INVALID_ATTRIBUTE',
    message,
    ...(details ?? {}),
  });

const isEmpty = (v: unknown) =>
  v === undefined ||
  v === null ||
  (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0);

function findDef(defs: AttrDef[], input: AttrInput): AttrDef {
  const id =
    input.attributeId != null && input.attributeId !== '' ? Number(input.attributeId) : null;
  const def =
    id != null
      ? defs.find((d) => d.attributeId === id)
      : input.code
        ? defs.find((d) => d.code === String(input.code).trim())
        : undefined;
  if (!def) {
    throw bad(
      `Thuộc tính ${input.code ?? input.attributeId ?? '?'} không tồn tại hoặc đã ngừng dùng`,
    );
  }
  return def;
}

function findOption(def: AttrDef, ref: unknown) {
  const s = String(ref).trim();
  const asId = /^\d+$/.test(s) ? Number(s) : null;
  const opt =
    def.options.find((o) => asId != null && o.optionId === asId) ??
    def.options.find((o) => o.value === s) ??
    def.options.find((o) => o.label.toLowerCase() === s.toLowerCase());
  if (!opt) throw bad(`Giá trị "${s}" không có trong thuộc tính ${def.name}`);
  if (opt.status !== 1) throw bad(`Giá trị "${opt.label}" của ${def.name} đã ngừng dùng`);
  return opt;
}

const emptyRow = (attributeId: number): ValueRow => ({
  attributeId,
  optionId: null,
  valueText: null,
  valueNumber: null,
  valueBoolean: null,
  valueDate: null,
});

/** Chuẩn hoá giá trị một thuộc tính theo data_type → các dòng EAV (MULTI_SELECT có thể nhiều dòng; rỗng → []). */
export function toRows(def: AttrDef, input: AttrInput): ValueRow[] {
  switch (def.dataType) {
    case 'SELECT': {
      const ref = input.optionId ?? input.value;
      if (isEmpty(ref)) return [];
      return [{ ...emptyRow(def.attributeId), optionId: findOption(def, ref).optionId }];
    }
    case 'MULTI_SELECT': {
      const refs =
        input.optionIds ??
        (Array.isArray(input.value) ? input.value : isEmpty(input.value) ? [] : [input.value]);
      const ids = [
        ...new Set(
          (refs as unknown[]).filter((r) => !isEmpty(r)).map((r) => findOption(def, r).optionId),
        ),
      ];
      return ids.map((optionId) => ({ ...emptyRow(def.attributeId), optionId }));
    }
    case 'NUMBER': {
      if (isEmpty(input.value)) return [];
      const n = Number(input.value);
      if (!Number.isFinite(n)) throw bad(`${def.name} phải là số`);
      return [{ ...emptyRow(def.attributeId), valueNumber: String(n) }];
    }
    case 'BOOLEAN': {
      if (isEmpty(input.value)) return [];
      const v = input.value;
      const b =
        v === true || v === 'true' || v === 1 || v === '1'
          ? true
          : v === false || v === 'false' || v === 0 || v === '0'
            ? false
            : null;
      if (b === null) throw bad(`${def.name} phải là đúng/sai`);
      return [{ ...emptyRow(def.attributeId), valueBoolean: b }];
    }
    case 'DATE': {
      if (isEmpty(input.value)) return [];
      const s = String(input.value).trim();
      const d = new Date(`${s}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
        Number.isNaN(d.getTime()) ||
        d.toISOString().slice(0, 10) !== s
      )
        throw bad(`${def.name} phải là ngày dạng YYYY-MM-DD`);
      return [{ ...emptyRow(def.attributeId), valueDate: s }];
    }
    default: {
      if (isEmpty(input.value)) return [];
      const s = String(input.value).trim();
      if (s.length > 2000) throw bad(`${def.name} quá dài (tối đa 2000 ký tự)`);
      return [{ ...emptyRow(def.attributeId), valueText: s }];
    }
  }
}

/** Kiểm và chuẩn hoá các thuộc tính client gửi cho MỘT product detail (không có thuộc tính bắt buộc). */
export function normalizeAttributeValues(
  defs: AttrDef[],
  inputs: AttrInput[] | null | undefined,
): ValueRow[] {
  if (inputs != null && !Array.isArray(inputs)) throw bad('attributes phải là mảng');
  const seen = new Set<number>();
  const rows: ValueRow[] = [];
  for (const input of inputs ?? []) {
    if (!input || typeof input !== 'object') throw bad('Giá trị thuộc tính không hợp lệ');
    const def = findDef(defs, input);
    if (seen.has(def.attributeId)) throw bad(`Thuộc tính ${def.name} bị gửi trùng`);
    seen.add(def.attributeId);
    rows.push(...toRows(def, input));
  }
  return rows;
}

/** Thuộc tính là nhóm option tách SKU khi kiểu SELECT. */
export const isOptionAttr = (def: Pick<AttrDef, 'dataType'> | undefined) =>
  def?.dataType === 'SELECT';

/** Các dòng option (SELECT) của một detail, theo thứ tự gửi lên. */
function optionRows(defs: AttrDef[], rows: Pick<ValueRow, 'attributeId' | 'optionId'>[]) {
  const byId = new Map(defs.map((d) => [d.attributeId, d]));
  return rows.filter((r) => r.optionId != null && isOptionAttr(byId.get(r.attributeId)));
}

/** Chữ ký tổ hợp option của một detail (không phụ thuộc thứ tự); null nếu detail không có option. */
export function axisSignature(
  defs: AttrDef[],
  rows: Pick<ValueRow, 'attributeId' | 'optionId'>[],
): string | null {
  const parts = optionRows(defs, rows)
    .map((r) => `${r.attributeId}:${r.optionId}`)
    .sort();
  return parts.length ? parts.join('|') : null;
}

/** Tên tự sinh từ nhãn các option theo thứ tự gửi lên, vd "Đỏ / M". */
export function buildDetailName(
  defs: AttrDef[],
  rows: Pick<ValueRow, 'attributeId' | 'optionId'>[],
): string | null {
  const byId = new Map(defs.map((d) => [d.attributeId, d]));
  const labels = optionRows(defs, rows)
    .map((r) => byId.get(r.attributeId)?.options.find((o) => o.optionId === r.optionId)?.label)
    .filter((l): l is string => Boolean(l));
  return labels.length ? labels.join(' / ') : null;
}

/** Tích Descartes: [[1,2],[3]] → [[1,3],[2,3]]. */
export function cartesian<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>(
    (acc, list) => acc.flatMap((prefix) => list.map((x) => [...prefix, x])),
    [[]],
  );
}

/** Tìm chữ ký trùng trong danh sách (detailId, signature). */
export function findDuplicateSignatures(
  items: { id: number; signature: string | null }[],
): number[][] {
  const by = new Map<string, number[]>();
  for (const it of items)
    if (it.signature) by.set(it.signature, [...(by.get(it.signature) ?? []), it.id]);
  return [...by.values()].filter((ids) => ids.length > 1);
}
