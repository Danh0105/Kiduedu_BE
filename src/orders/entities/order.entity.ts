import type { Relation } from 'typeorm';
// src/orders/entities/order.entity.ts
import { Entity, Column, OneToMany, ManyToOne, JoinColumn, Index } from 'typeorm';
import { OrderItem } from './order-item.entity';
import { User } from '../../users/entities/user.entity';
import { Promotion } from '../../promotions/entities/promotion.entity';
import { Address } from 'src/users/entities/address.entity';
import { AppBaseEntity } from 'src/common/entities/base.entity';
import { Customer } from 'src/customers/entities/customer.entity';

@Entity('orders')
export class Order extends AppBaseEntity {
  @Column({
    name: 'subtotal',
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  subtotal: number;

  @Column({
    name: 'discount_amount',
    type: 'numeric',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  discountAmount: number;

  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  totalAmount: number;

  @Column({
    name: 'status',
    type: 'varchar',
    default: 'Pending',
  })
  status: string;

  @Column({
    name: 'order_date',
    type: 'timestamptz',
    default: () => 'now()',
  })
  orderDate: Date;

  /** Tài khoản đã đặt đơn (null: khách không đăng nhập). Khách hàng của đơn là customer_id. */
  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @Index('orders_customer_id_idx')
  @Column({ name: 'customer_id', type: 'int', nullable: true })
  customerId: number | null;

  @Column({ name: 'promotion_id', type: 'int', nullable: true })
  promotionId: number | null;

  /** Sale phụ trách đơn (users.user_id), chốt lúc tạo đơn từ customer_sale; KPI sale tính theo cột này. */
  @Column({ name: 'sale_id', type: 'int', nullable: true })
  saleId: number | null;

  // ====== Quan hệ ======

  @ManyToOne(() => User, (user) => user.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'user_id' })
  user?: Relation<User | null>;

  @ManyToOne(() => Customer, (customer) => customer.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'customer_id' })
  customer?: Relation<Customer | null>;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'sale_id' })
  sale?: Relation<User | null>;

  @ManyToOne(() => Promotion, (promo) => promo.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'promotion_id' })
  promotion?: Relation<Promotion | null>;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: ['remove'] })
  items: Relation<OrderItem[]>;

  @ManyToOne(() => Address, { nullable: true, eager: true })
  @JoinColumn({ name: 'shipping_address_id' })
  shippingAddress?: Relation<Address | null>;

  @Column({ name: 'shipping_address_id', type: 'int', nullable: true })
  shippingAddressId: number | null;

  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 30,
    default: 'cod',
  })
  paymentMethod: 'cod' | 'momo' | 'vnpay' | 'vietqr';

  @Column({
    name: 'payment_status',
    type: 'varchar',
    length: 30,
    default: 'Pending',
  })
  paymentStatus: 'Pending' | 'Paid' | 'Failed' | 'Cancelled' | 'Expired';
  @Column({ name: 'trans_id', type: 'varchar', length: 50, nullable: true })
  transId: string | null;

  @Column({ name: 'bank_trans_id', type: 'varchar', length: 50, nullable: true, unique: true })
  bankTransId: string | null;
}
