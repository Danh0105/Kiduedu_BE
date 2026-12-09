/** MST: 10 số, 10 số-3 số (đơn vị phụ thuộc / chi nhánh) hoặc 12 số (số định danh cá nhân). */
export const TAX_CODE_PATTERN = /^(\d{10}(-\d{3})?|\d{12})$/;

/** Bỏ khoảng trắng, dấu chấm; chuẩn hoá "0101234567 001" / "0101234567-001". Không hợp lệ → null. */
export function normalizeTaxCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const compact = input.replace(/[\s.]/g, '');
  const withDash = /^\d{13}$/.test(compact)
    ? `${compact.slice(0, 10)}-${compact.slice(10)}`
    : compact;
  return TAX_CODE_PATTERN.test(withDash) ? withDash : null;
}
