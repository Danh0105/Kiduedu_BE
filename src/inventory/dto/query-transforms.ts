import type { TransformFnParams } from 'class-transformer';

const raw = ({ obj, key }: TransformFnParams): unknown => (obj as Record<string, unknown>)[key];
const blank = (v: unknown) => v === undefined || v === null || v === '';

/**
 * Query/form value → number, '' / null → undefined (để @IsOptional bỏ qua).
 * Đọc giá trị gốc (obj[key]) nên không dùng kèm @Type(() => Number). Chuỗi không phải số → NaN → @IsInt/@IsNumber báo lỗi.
 */
export const toOptionalNumber = (p: TransformFnParams): number | undefined => {
  const v = raw(p);
  return blank(v) ? undefined : Number(v);
};

/** '' / null → undefined; giữ nguyên giá trị khác. */
export const toOptionalValue = (p: TransformFnParams): unknown => {
  const v = raw(p);
  return blank(v) ? undefined : v;
};
