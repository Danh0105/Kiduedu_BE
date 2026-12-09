import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryColumn } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';
import { User } from 'src/users/entities/user.entity';
import { Customer } from './customer.entity';

/**
 * Khách hàng được sale nào giới thiệu (scripts/sql/20261209_customer_sale.sql). Mỗi khách tối đa 1 sale.
 * createdAt = thời điểm ghi nhận giới thiệu, dùng đếm khách mới cho KPI sale.
 */
@Entity('customer_sale')
@Index('customer_sale_sale_created_idx', ['saleId', 'createdAt'])
export class CustomerSale extends AuditEntity {
  @PrimaryColumn({ name: 'customer_id', type: 'int' })
  customerId: number;

  @OneToOne(() => Customer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customer_id' })
  customer?: Relation<Customer>;

  /** users.user_id của tài khoản sale (role SALE). */
  @Column({ name: 'sale_id', type: 'int' })
  saleId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sale_id' })
  sale?: Relation<User>;
}
