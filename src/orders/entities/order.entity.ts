import type { Relation } from 'typeorm';
// src/orders/entities/order.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { OrderItem } from './order-item.entity';
import { User } from '../../users/entities/user.entity';
import { Promotion } from '../../promotions/entities/promotion.entity';
import { Address } from 'src/users/entities/address.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('orders')
export class Order extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'order_id' })
  orderId: number;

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

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @Column({ name: 'promotion_id', type: 'int', nullable: true })
  promotionId: number | null;

  // ====== Quan hệ ======

  @ManyToOne(() => User, (user) => user.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'user_id' })
  user?: Relation<User | null>;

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
