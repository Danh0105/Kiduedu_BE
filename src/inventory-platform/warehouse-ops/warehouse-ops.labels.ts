/** Nhãn tiếng Việt + quy tắc thuần cho nghiệp vụ kho (feature warehouse-operations). */

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  RECEIPT: 'Nhập mua',
  OPENING: 'Tồn đầu kỳ',
  CUSTOMER_RETURN: 'Khách trả hàng',
  PRODUCTION_RECEIPT: 'Nhập sản xuất',
  ISSUE: 'Xuất khác',
  SALES_ISSUE: 'Xuất bán',
  DISPOSAL: 'Xuất huỷ / hỏng',
  SUPPLIER_RETURN: 'Trả nhà cung cấp',
  PRODUCTION_CONSUMPTION: 'Xuất sản xuất',
  RESERVATION_ISSUE: 'Xuất bán (giữ hàng)',
  TRANSFER: 'Chuyển kho',
  ADJUSTMENT: 'Điều chỉnh',
  STOCKTAKE_ADJUSTMENT: 'Điều chỉnh kiểm kê',
  REVERSAL: 'Đảo chứng từ',
};

export const STOCKTAKE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Nháp',
  COUNTING: 'Đang đếm',
  SUBMITTED: 'Chờ duyệt',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã huỷ',
};

export const BATCH_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang dùng',
  QUARANTINE: 'Cách ly',
  RECALLED: 'Thu hồi',
  CLOSED: 'Đã đóng',
};

export const ADJUSTMENT_REASONS = ['DAMAGED', 'LOST', 'FOUND', 'CORRECTION', 'OTHER'] as const;
export const ISSUE_TYPES = ['ISSUE', 'DISPOSAL', 'SUPPLIER_RETURN'] as const;
/** Trạng thái lô admin được đặt (CLOSED do hệ thống quản lý). */
export const SETTABLE_BATCH_STATUSES = ['ACTIVE', 'QUARANTINE', 'RECALLED'] as const;

export const typeLabel = (type: string | null | undefined) =>
  (type && DOCUMENT_TYPE_LABELS[type]) || type || '';

/** product_detail_id từ SKU platform (KD-V-<id>) hoặc externalProductId (variant:<id>). */
export function productDetailIdOf(ref: string | null | undefined): number | null {
  const m = /^(?:KD-V-|variant:)(\d+)$/.exec(String(ref ?? ''));
  return m ? Number(m[1]) : null;
}

/** Lô sinh từ dòng phiếu nhập: RI-<inventory_receipt_items.item_id>. */
export function receiptItemIdOfBatch(batchNumber: string | null | undefined): number | null {
  const m = /^RI-(\d+)$/.exec(String(batchNumber ?? ''));
  return m ? Number(m[1]) : null;
}

/** 'YYYY-MM-DD' (giờ VN) hoặc ISO datetime → ISO datetime có offset cho platform. */
export function dayBoundary(
  v: string | null | undefined,
  edge: 'start' | 'end',
): string | undefined {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s))
    return `${s}T${edge === 'start' ? '00:00:00.000' : '23:59:59.999'}+07:00`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export const toNum = (v: string | number | null | undefined): number | null =>
  v == null || v === '' ? null : Number(v);

/** Số lượng dạng chuỗi thập phân platform (tối đa 6 số lẻ). */
export function decimal(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new RangeError('quantity');
  return String(Math.round(n * 1e6) / 1e6);
}

/** Dấu số lượng của một movement trên dòng thời gian (âm = ra khỏi kho). */
export function signedQuantity(movementType: string, quantity: string | number): number {
  const q = Number(quantity);
  return /OUT$/.test(movementType) ? -Math.abs(q) : Math.abs(q);
}

/** Ẩn số sổ sách khi đếm mù (user không có quyền duyệt kiểm kê). */
export function maskStocktakeLine<
  T extends { expectedQuantity: number | null; difference: number | null },
>(line: T, blind: boolean): T {
  return blind ? { ...line, expectedQuantity: null, difference: null } : line;
}
