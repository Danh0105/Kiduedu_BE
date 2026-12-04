import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';
import { Customer } from 'src/customers/entities/customer.entity';

@Entity('customer_address')
@Index('customer_address_customer_id_idx', ['customerId'])
@Index('customer_address_default_customer_id_idx', ['customerId'], {
  unique: true,
  where: 'is_default',
})
export class CustomerAddress extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'customer_id', type: 'int' })
  customerId: number;

  @ManyToOne(() => Customer, (customer) => customer.addresses, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'customer_id' })
  customer: Relation<Customer>;

  @Column({ type: 'varchar', length: 50, nullable: true })
  label: string | null;

  /** Tên người nhận hàng. */
  @Column({ name: 'full_name', length: 100 })
  fullName: string;

  @Column({ name: 'phone_number', length: 20 })
  phoneNumber: string;

  @Column({ length: 255 })
  street: string;

  @Column({ length: 100 })
  ward: string;

  @Column({ length: 100 })
  district: string;

  @Column({ length: 100 })
  city: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault: boolean;
}
