import type { Relation } from 'typeorm';
import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Order } from './order.entity';
import { ProductVariant } from '../../products/entities/product-variant.entity';
import { AppBaseEntity } from 'src/common/entities/base.entity';

const money = {
  to: (v: number) => v,
  from: (v: string) => Number(v),
};

@Entity('order_items')
export class OrderItem extends AppBaseEntity {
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
    name: 'discount_amount',
    type: 'numeric',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: money,
  })
  discountAmount: number;

  /** Thành tiền dòng = quantity * price_per_unit - discount_amount. */
  @Column({ name: 'total_amount', type: 'numeric', precision: 15, scale: 2, transformer: money })
  totalAmount: number;
}
