import type { Relation } from 'typeorm';
import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Order } from '../../orders/entities/order.entity';
import { PromotionBanner } from './promotion-banner.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
import type { PromotionType } from '../promotion-rules';

/**
 * Khuyến mãi — một bảng duy nhất. Mỗi dòng áp cho đúng một đối tượng:
 *   type = PRODUCT_DETAIL → ref_id = product_detail_id
 *   type = PRODUCT        → ref_id = product_id
 *   type = CATEGORY       → ref_id = category_id
 *   type = ORDER          → ref_id NULL (giảm cả đơn)
 * code có giá trị = voucher (khách nhập mã); quantity = số lượt dùng tối đa (NULL = không giới hạn).
 */
@Entity('promotions')
@Index('promotions_type_ref_idx', ['type', 'refId'])
export class Promotion extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'promotion_id' })
  id: number;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 20, default: 'ORDER' })
  type: PromotionType;

  @Column({ name: 'ref_id', type: 'int', nullable: true })
  refId: number | null;

  @Column({ name: 'code', type: 'varchar', length: 50, unique: true, nullable: true })
  code: string | null;

  @Column({ name: 'discount_type', type: 'enum', enum: ['percentage', 'fixed_amount'] })
  discountType: 'percentage' | 'fixed_amount';

  @Column({ name: 'discount_value', type: 'decimal', precision: 10, scale: 2 })
  discountValue: number;

  @Column({ name: 'start_date', type: 'timestamptz' })
  startDate: Date;

  @Column({ name: 'end_date', type: 'timestamptz' })
  endDate: Date;

  /** Số lượt dùng tối đa (NULL = không giới hạn). */
  @Column({ name: 'quantity', type: 'int', nullable: true })
  quantity: number | null;

  @Column({ name: 'used_count', type: 'int', default: 0 })
  usedCount: number;

  @Column({ name: 'min_order_value', type: 'decimal', precision: 12, scale: 2, nullable: true })
  minOrderValue: number | null;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @OneToMany(() => PromotionBanner, (banner) => banner.promotion)
  banners: Relation<PromotionBanner[]>;

  @OneToMany(() => Order, (order) => order.promotion)
  orders: Relation<Order[]>;
}
