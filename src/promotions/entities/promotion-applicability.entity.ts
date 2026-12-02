import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Promotion } from './promotion.entity';
import { Product } from '../../products/entities/product.entity';
import { Category } from '../../categories/entities/category.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('promotion_applicability')
export class PromotionApplicability extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'applicability_id' })
  id: number;

  @ManyToOne(() => Promotion, (promotion) => promotion.applicability, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'promotion_id' })
  promotion: Relation<Promotion>;

  @ManyToOne(() => Product, {
    nullable: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'product_id' })
  product: Relation<Product | null>;

  @ManyToOne(() => Category, {
    nullable: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category | null>;
}
