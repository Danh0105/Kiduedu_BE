import type { Relation } from 'typeorm';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ProductDetail } from './product-detail.entity';

/** Giá BÁN của product detail theo thời gian ('base' | 'promo'). Giá vốn lấy từ lô nhập, không lưu ở đây. */
@Entity('product_detail_prices')
export class ProductDetailPrice {
  @PrimaryGeneratedColumn({ name: 'price_id' })
  priceId: number;

  @Column({ name: 'product_detail_id' })
  productDetailId: number;

  @Column({ name: 'price_type', length: 50 })
  priceType: string;

  @Column({ name: 'currency_code', length: 3, default: 'VND' })
  currencyCode: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  price: number;

  @Column({ name: 'start_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  startAt: Date;

  @Column({ name: 'end_at', type: 'timestamp', nullable: true })
  endAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @ManyToOne(() => ProductDetail, (d) => d.prices, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_detail_id' })
  productDetail: Relation<ProductDetail>;
}
