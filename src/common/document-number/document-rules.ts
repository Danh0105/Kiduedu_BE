/** Quy tắc thuần cho số phiếu, lý do, tham chiếu và diễn giải phiếu kho (FE admin có bản tương ứng). */

export type DocumentKind = 'receipt' | 'issue' | 'transfer';
export const DOCUMENT_PREFIX: Record<DocumentKind, string> = {
  receipt: 'NK',
  issue: 'XK',
  transfer: 'CK',
};

export const RECEIPT_REASONS = {
  PURCHASE: 'Nhập hàng từ nhà cung cấp',
  CUSTOMER_RETURN: 'Nhập hàng khách trả lại',
  OTHER: 'Nhập khác',
} as const;
export type ReceiptReason = keyof typeof RECEIPT_REASONS;

export const ISSUE_REASONS = {
  ISSUE: 'Xuất khác',
  DISPOSAL: 'Xuất huỷ / hỏng',
  SUPPLIER_RETURN: 'Trả hàng nhà cung cấp',
} as const;
export type IssueReason = keyof typeof ISSUE_REASONS;

export const REFERENCE_TYPES = {
  ORDER: 'Đơn hàng',
  PURCHASE_ORDER: 'Đơn đặt hàng',
  OTHER: 'Chứng từ khác',
} as const;
export type ReferenceType = keyof typeof REFERENCE_TYPES;

/** Ngày theo giờ Việt Nam: 'YYYY-MM-DD'. */
export function vnDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** NK + 20261202 + 0001 */
export function formatDocumentNumber(prefix: string, day: string, no: number): string {
  if (!Number.isInteger(no) || no < 1) throw new RangeError('document number');
  return `${prefix}${day.replace(/-/g, '')}${String(no).padStart(4, '0')}`;
}

export const orderCode = (orderId: number) => `DH${String(orderId).padStart(4, '0')}`;

/** 'DH0012' | '#12' | '12' → 12 */
export function parseOrderRef(value: string | null | undefined): number | null {
  const s = String(value ?? '').trim();
  if (!/^(?:DH|#)?\d+$/i.test(s)) return null;
  const id = Number(s.replace(/^(?:DH|#)/i, ''));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

interface RefInput {
  referenceType?: string | null;
  referenceNo?: string | null;
}
const refText = ({ referenceType, referenceNo }: RefInput) => {
  const no = String(referenceNo ?? '').trim();
  if (!no) return null;
  if (referenceType === 'ORDER') return `đơn hàng ${no}`;
  if (referenceType === 'PURCHASE_ORDER') return `đơn đặt hàng ${no}`;
  return `chứng từ ${no}`;
};

export function describeReceipt(
  input: RefInput & { reasonCode?: string | null; supplierName?: string | null },
): string {
  const ref = refText(input);
  if (input.reasonCode === 'CUSTOMER_RETURN')
    return ref ? `Nhập kho từ ${ref} (khách trả hàng)` : 'Nhập hàng khách trả lại';
  if (input.reasonCode === 'OTHER') return ref ? `Nhập kho từ ${ref}` : 'Nhập kho khác';
  const supplier = input.supplierName?.trim();
  const base = supplier ? `Nhập hàng từ nhà cung cấp ${supplier}` : 'Nhập hàng từ nhà cung cấp';
  return ref ? `${base} theo ${ref}` : base;
}

export function describeIssue(
  input: RefInput & { reasonCode?: string | null; supplierName?: string | null },
): string {
  const ref = refText(input);
  if (input.referenceType === 'ORDER' && ref) return `Xuất kho từ ${ref}`;
  const base =
    input.reasonCode === 'DISPOSAL'
      ? 'Xuất huỷ hàng hỏng'
      : input.reasonCode === 'SUPPLIER_RETURN'
        ? 'Xuất trả hàng nhà cung cấp'
        : 'Xuất kho khác';
  return ref ? `${base} theo ${ref}` : base;
}

export function describeTransfer(
  input: RefInput & { fromName?: string | null; toName?: string | null },
): string {
  const ref = refText(input);
  const base = `Chuyển kho từ ${input.fromName || 'kho nguồn'} đến ${input.toName || 'kho đích'}`;
  return ref ? `${base} theo ${ref}` : base;
}
