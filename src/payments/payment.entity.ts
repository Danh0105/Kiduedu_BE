import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const PAYMENT_PROVIDER = { MOMO: 'momo', VNPAY: 'vnpay', VIETINBANK: 'vietinbank' } as const;
export const PAYMENT_STATUS = { SUCCESS: 'SUCCESS', FAILED: 'FAILED' } as const;

/**
 * Nhật ký thanh toán qua cổng (mỗi IPN = 1 dòng). Bảng có sẵn trên DB.
 * (provider, trans_id) unique khi trans_id có giá trị → một giao dịch cổng chỉ ghi nhận một lần.
 */
@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn({ name: 'payment_id' })
  paymentId: number;

  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @Column({ type: 'varchar', length: 50 })
  provider: string;

  @Column({ name: 'trans_id', type: 'varchar', length: 100, nullable: true })
  transId: string | null;

  @Column({ type: 'numeric', precision: 15, scale: 2 })
  amount: string;

  @Column({ type: 'varchar', length: 30 })
  status: string;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ name: 'raw_ipn', type: 'jsonb', nullable: true })
  rawIpn: unknown;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
