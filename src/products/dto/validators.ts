import { BadRequestException } from '@nestjs/common';
import { Transform, plainToInstance } from 'class-transformer';
import type { ClassConstructor, TransformFnParams } from 'class-transformer';
import { ValidateBy, buildMessage } from 'class-validator';
import type { ValidationOptions } from 'class-validator';

/** Giá trị nguyên thuỷ cho phép trong thuộc tính EAV / tham chiếu option. */
export type Scalar = string | number | boolean;

const isScalar = (v: unknown): v is Scalar =>
  typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean';

/** 'true'/'1'/1 → true, 'false'/'0'/0 → false; giá trị khác giữ nguyên để @IsBoolean báo lỗi. */
export const ToBoolean = () =>
  Transform(({ value }: TransformFnParams): unknown => {
    if (value === true || value === 'true' || value === '1' || value === 1) return true;
    if (value === false || value === 'false' || value === '0' || value === 0) return false;
    return value;
  });

/** Số từ FormData / JSON; '' và 'null' → null (để service báo lỗi nghiệp vụ như cũ). */
export const ToNullableNumber = () =>
  Transform(({ value }: TransformFnParams): unknown => {
    if (value === undefined) return undefined;
    if (value === null || value === '' || value === 'null') return null;
    return typeof value === 'string' || typeof value === 'number' ? Number(value) : value;
  });

/** Danh sách id trong query: '1,2' (hoặc lặp tham số) → [1, 2]. */
export const ToIdList = () =>
  Transform(({ value }: TransformFnParams): unknown =>
    value === undefined || value === ''
      ? undefined
      : (Array.isArray(value) ? value : String(value).split(',')).map(Number),
  );

/** Viết hoa chuỗi (enum như trackingType gửi chữ thường vẫn hợp lệ, như service cũ). */
export const ToUpperCase = () =>
  Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  );

/**
 * Trường mảng có thể đến dạng chuỗi JSON (multipart/form-data): parse rồi dựng instance DTO
 * cho từng phần tử để @ValidateNested kiểm. JSON hỏng → 400 với message cho trước.
 */
export const JsonArrayOf = <T extends object>(cls: ClassConstructor<T>, invalidJson: string) =>
  Transform(({ value }: TransformFnParams): unknown => {
    let parsed: unknown = value;
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value);
      } catch {
        throw new BadRequestException(invalidJson);
      }
    }
    if (!Array.isArray(parsed)) return parsed;
    return parsed.map((item: unknown) =>
      item && typeof item === 'object' && !(item instanceof cls)
        ? plainToInstance(cls, item as Record<string, unknown>)
        : item,
    );
  });

/** string | number (vd optionId có thể là id, value hoặc nhãn option). */
export function IsStringOrNumber(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isStringOrNumber',
      validator: {
        validate: (v: unknown) =>
          typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)),
        defaultMessage: buildMessage((p) => `${p}$property phải là số hoặc chuỗi`, options),
      },
    },
    options,
  );
}

/** Giá trị nguyên thuỷ (string/number/boolean) hoặc mảng các giá trị đó. */
export function IsScalarOrScalarArray(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isScalarOrScalarArray',
      validator: {
        validate: (v: unknown) => isScalar(v) || (Array.isArray(v) && v.every(isScalar)),
        defaultMessage: buildMessage(
          (p) => `${p}$property phải là chuỗi, số, đúng/sai hoặc mảng các giá trị đó`,
          options,
        ),
      },
    },
    options,
  );
}

/** Chuỗi (JSON từ FormData) hoặc object/mảng (body JSON). Service tự parse và kiểm chi tiết. */
export function IsJsonOrString(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isJsonOrString',
      validator: {
        validate: (v: unknown) => typeof v === 'string' || (typeof v === 'object' && v !== null),
        defaultMessage: buildMessage(
          (p) => `${p}$property phải là chuỗi JSON, object hoặc mảng`,
          options,
        ),
      },
    },
    options,
  );
}

/** Object { [key]: (string|number)[] } — vd axes khi sinh tổ hợp SKU. */
export function IsArrayRecord(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isArrayRecord',
      validator: {
        validate: (v: unknown) =>
          typeof v === 'object' &&
          v !== null &&
          !Array.isArray(v) &&
          Object.values(v).every(
            (list) =>
              Array.isArray(list) &&
              list.every(
                (x) => typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x)),
              ),
          ),
        defaultMessage: buildMessage(
          (p) => `${p}$property phải có dạng { mã thuộc tính: [optionId, ...] }`,
          options,
        ),
      },
    },
    options,
  );
}
