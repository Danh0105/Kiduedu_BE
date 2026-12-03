import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, ManyToOne, Column, JoinColumn } from 'typeorm';
import { Cart } from './cart.entity';
import { ProductDetail } from '../../product-details/entities/product-detail.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

/** Một dòng giỏ = một SKU (product_detail_id). Không lưu product_id: suy ra từ SKU khi cần. */
@Entity('cart_items')
// Unique (cart_id, product_detail_id): index cart_items_cart_detail_uq trong scripts/sql/20261203_product_detail_only.sql.
export class CartItem extends AuditEntity {
  @PrimaryGeneratedColumn()
  cart_item_id: number;

  @ManyToOne(() => Cart, (cart) => cart.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'cart_id' })
  cart: Relation<Cart>;

  @Column({ name: 'product_detail_id', type: 'int' })
  productDetailId: number;

  @ManyToOne(() => ProductDetail, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_detail_id' })
  productDetail: Relation<ProductDetail>;

  @Column({ type: 'int' })
  quantity: number;
}
