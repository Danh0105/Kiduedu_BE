import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Order } from './order.entity';
import { ProductVariant } from '../../products/entities/product-variant.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('order_items')
export class OrderItem extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'order_item_id' })
  orderItemId: number;

  @Index()
  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @ManyToOne(() => Order, (order) => order.items, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order>;

  @Column({ name: 'product_detail_id', type: 'int', nullable: true })
  variantId: number | null;

  @ManyToOne(() => ProductVariant, (variant) => variant.orderItems, {
    nullable: true,
    onDelete: 'RESTRICT', // không cho xóa variant khi đã có order
    onUpdate: 'CASCADE',
  })
  @JoinColumn({ name: 'product_detail_id', referencedColumnName: 'productDetailId' })
  variant: Relation<ProductVariant | null>;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  @Column({
    name: 'price_per_unit',
    type: 'numeric',
    nullable: false,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  pricePerUnit: number;

  @Column({
    name: 'cost_price',
    type: 'numeric',
    nullable: true,
    default: 0,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | null) => (value === null ? null : Number(value)),
    },
  })
  costPrice: number | null;

  @Column({
    name: 'attributes',
    type: 'jsonb',
    nullable: false,
    default: () => `'{}'::jsonb`,
  })
  attributes: Record<string, any>;
}
