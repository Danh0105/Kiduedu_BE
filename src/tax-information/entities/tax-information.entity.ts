import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';
import { Customer } from 'src/customers/entities/customer.entity';

export type InvoiceBuyerType = 'company' | 'individual';

/**
 * Thông tin xuất hoá đơn VAT của khách (nhiều bản / khách, một bản mặc định).
 * tax_code không sửa được: đổi MST = pháp nhân khác → tạo bản mới. Đơn hàng chụp lại các trường này (orders.invoice_*).
 */
@Entity('tax_information')
@Index('tax_information_customer_id_idx', ['customerId'])
@Index('tax_information_default_customer_idx', ['customerId'], {
  unique: true,
  where: 'is_default',
})
@Index('tax_information_customer_tax_code_key', ['customerId', 'taxCode'], {
  unique: true,
  where: 'tax_code IS NOT NULL',
})
export class TaxInformation extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'customer_id', type: 'int' })
  customerId: number;

  @ManyToOne(() => Customer, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customer_id' })
  customer?: Relation<Customer>;

  @Column({ name: 'buyer_type', type: 'varchar', length: 20, default: 'company' })
  buyerType: InvoiceBuyerType;

  /** Tên công ty / họ tên người mua. */
  @Column({ type: 'varchar', length: 255 })
  name: string;

  /** MST 10 số, 10 số-3 số (chi nhánh) hoặc 12 số (CCCD, cá nhân từ 01/07/2025). */
  @Index('tax_information_tax_code_idx')
  @Column({ name: 'tax_code', type: 'varchar', length: 14, nullable: true })
  taxCode: string | null;

  /** Địa chỉ đăng ký kinh doanh / thường trú ghi trên hoá đơn. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  address: string | null;

  /** Email nhận hoá đơn điện tử. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  email: string | null;

  /** Người mua hàng ghi trên hoá đơn (tuỳ chọn). */
  @Column({ name: 'buyer_name', type: 'varchar', length: 100, nullable: true })
  buyerName: string | null;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault: boolean;
}
