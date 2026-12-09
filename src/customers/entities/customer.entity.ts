import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, OneToMany, OneToOne } from 'typeorm';
import { AppBaseEntity } from 'src/common/entities/base.entity';
import { User } from 'src/users/entities/user.entity';
import { Order } from 'src/orders/entities/order.entity';
import { CustomerAddress } from 'src/customer-address/entities/customer-address.entity';

export enum CustomerType {
  INDIVIDUAL = 'individual',
  BUSINESS = 'business',
}

/** Nguồn tạo hồ sơ: đặt hàng không đăng nhập, đăng ký tài khoản, admin tạo, sale nhập. */
export type CustomerSource = 'guest' | 'account' | 'admin' | 'sale';

/**
 * Hồ sơ khách hàng, tách khỏi tài khoản đăng nhập (users).
 * user_id = null: khách chưa có tài khoản. Nhận diện khách bằng phone (đã chuẩn hoá 0xxxxxxxxx, unique).
 */
@Entity('customers')
export class Customer extends AppBaseEntity {
  @Index('customers_user_id_key', { unique: true, where: 'user_id IS NOT NULL' })
  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @OneToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user?: Relation<User | null>;

  @Column({
    name: 'customer_type',
    type: 'enum',
    enum: CustomerType,
    enumName: 'customers_customer_type_enum',
    default: CustomerType.INDIVIDUAL,
  })
  customerType: CustomerType;

  @Column({ name: 'full_name', type: 'varchar', length: 100 })
  fullName: string;

  @Index('customers_phone_key', { unique: true, where: 'phone IS NOT NULL' })
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  email: string | null;

  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth: string | null;

  @Column({ name: 'company_name', type: 'varchar', length: 255, nullable: true })
  companyName: string | null;

  @Column({ name: 'tax_id', type: 'varchar', length: 20, nullable: true })
  taxId: string | null;

  @Column({ name: 'invoice_email', type: 'varchar', length: 100, nullable: true })
  invoiceEmail: string | null;

  @Column({ type: 'varchar', length: 20, default: 'guest' })
  source: CustomerSource;

  @OneToMany(() => Order, (order) => order.customer)
  orders?: Relation<Order[]>;

  @OneToMany(() => CustomerAddress, (address) => address.customer)
  addresses?: Relation<CustomerAddress[]>;
}
