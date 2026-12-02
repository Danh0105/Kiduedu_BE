import {
  describeIssue,
  describeReceipt,
  describeTransfer,
  formatDocumentNumber,
  orderCode,
  parseOrderRef,
  vnDate,
} from './document-rules';

describe('document rules', () => {
  it('formats NK/XK/CK numbers per VN day', () => {
    expect(formatDocumentNumber('NK', '2026-12-02', 1)).toBe('NK202612020001');
    expect(formatDocumentNumber('XK', '2026-12-02', 123)).toBe('XK202612020123');
    expect(() => formatDocumentNumber('CK', '2026-12-02', 0)).toThrow();
    // 18:30 UTC = 01:30 hôm sau giờ VN
    expect(vnDate(new Date('2026-12-01T18:30:00Z'))).toBe('2026-12-02');
  });
  it('parses order references', () => {
    expect(parseOrderRef('DH0012')).toBe(12);
    expect(parseOrderRef('#7')).toBe(7);
    expect(parseOrderRef('abc')).toBeNull();
    expect(orderCode(12)).toBe('DH0012');
  });
  it('builds descriptions', () => {
    expect(describeReceipt({ reasonCode: 'PURCHASE', supplierName: 'Panasonic' })).toBe(
      'Nhập hàng từ nhà cung cấp Panasonic',
    );
    expect(
      describeReceipt({
        reasonCode: 'PURCHASE',
        supplierName: 'ABC',
        referenceType: 'PURCHASE_ORDER',
        referenceNo: 'PO-1',
      }),
    ).toBe('Nhập hàng từ nhà cung cấp ABC theo đơn đặt hàng PO-1');
    expect(
      describeReceipt({
        reasonCode: 'CUSTOMER_RETURN',
        referenceType: 'ORDER',
        referenceNo: 'DH0012',
      }),
    ).toBe('Nhập kho từ đơn hàng DH0012 (khách trả hàng)');
    expect(
      describeIssue({ reasonCode: 'ISSUE', referenceType: 'ORDER', referenceNo: 'DH0012' }),
    ).toBe('Xuất kho từ đơn hàng DH0012');
    expect(describeIssue({ reasonCode: 'DISPOSAL' })).toBe('Xuất huỷ hàng hỏng');
    expect(describeTransfer({ fromName: 'Kho HCM', toName: 'Kho Tây Ninh' })).toBe(
      'Chuyển kho từ Kho HCM đến Kho Tây Ninh',
    );
  });
});
