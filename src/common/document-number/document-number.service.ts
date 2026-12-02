import { BadRequestException, Global, Injectable, Module } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  DOCUMENT_PREFIX,
  DocumentKind,
  ReferenceType,
  formatDocumentNumber,
  orderCode,
  parseOrderRef,
  vnDate,
} from './document-rules';

type Db = Pick<EntityManager, 'query'> | Pick<DataSource, 'query'>;

/**
 * Số phiếu kho NK/XK/CK + yyyyMMdd + 4 số, đếm lại mỗi ngày theo từng tiền tố.
 * next() tăng số nguyên tử (INSERT … ON CONFLICT … RETURNING); gọi trong transaction tạo phiếu
 * để phiếu bị rollback không làm nhảy số.
 */
@Injectable()
export class DocumentNumberService {
  constructor(private readonly dataSource: DataSource) {}

  async next(
    kind: DocumentKind | string,
    db: Db = this.dataSource,
    now = new Date(),
  ): Promise<string> {
    const prefix = DOCUMENT_PREFIX[kind as DocumentKind] ?? kind;
    const day = vnDate(now);
    const [row] = await db.query(
      `INSERT INTO inventory_document_sequences (prefix, seq_date, last_no) VALUES ($1, $2, 1)
       ON CONFLICT (prefix, seq_date) DO UPDATE
         SET last_no = inventory_document_sequences.last_no + 1, updated_at = now()
       RETURNING last_no`,
      [prefix, day],
    );
    return formatDocumentNumber(prefix, day, Number(row.last_no));
  }

  /** Số dự kiến (không giữ chỗ) để hiển thị trên form. */
  async peek(kind: DocumentKind, now = new Date()): Promise<string> {
    const prefix = DOCUMENT_PREFIX[kind];
    if (!prefix) throw new BadRequestException('Loại phiếu không hợp lệ');
    const day = vnDate(now);
    const [row] = await this.dataSource.query(
      'SELECT last_no FROM inventory_document_sequences WHERE prefix = $1 AND seq_date = $2',
      [prefix, day],
    );
    return formatDocumentNumber(prefix, day, Number(row?.last_no ?? 0) + 1);
  }

  /**
   * Chuẩn hoá tham chiếu: ORDER phải là đơn tồn tại (trả mã DHxxxx); loại khác giữ mã nhập tay.
   * Không có số tham chiếu → bỏ cả loại.
   */
  async normalizeReference(
    referenceType: string | null | undefined,
    referenceNo: string | null | undefined,
    db: Db = this.dataSource,
  ): Promise<{
    referenceType: ReferenceType | null;
    referenceNo: string | null;
    orderId: number | null;
  }> {
    const no = String(referenceNo ?? '').trim();
    if (!no) return { referenceType: null, referenceNo: null, orderId: null };
    const type = (referenceType || 'OTHER') as ReferenceType;
    if (type !== 'ORDER')
      return { referenceType: type, referenceNo: no.slice(0, 100), orderId: null };
    const orderId = parseOrderRef(no);
    const [order] = orderId
      ? await db.query('SELECT order_id FROM orders WHERE order_id = $1', [orderId])
      : [];
    if (!order) throw new BadRequestException(`Không tìm thấy đơn hàng ${no}`);
    return { referenceType: 'ORDER', referenceNo: orderCode(orderId!), orderId };
  }
}

@Global()
@Module({ providers: [DocumentNumberService], exports: [DocumentNumberService] })
export class DocumentNumberModule {}
