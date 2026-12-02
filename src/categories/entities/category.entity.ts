import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { Product } from '../../products/entities/product.entity';
import { CategoryAttribute } from 'src/products/entities/category-attribute.entity';
import { PromotionApplicability } from 'src/promotions/entities/promotion-applicability.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('categories')
export class Category extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'category_id' })
  categoryId: number;

  @Column({ name: 'category_name', length: 100 })
  categoryName: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;

  @ManyToOne(() => Category, (category) => category.children, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'parent_category_id' })
  parent: Relation<Category | null>;

  @OneToMany(() => Category, (category) => category.parent)
  children: Relation<Category[]>;

  @OneToMany(() => Product, (product) => product.category)
  products: Relation<Product[]>;

  @OneToMany(() => CategoryAttribute, (ca) => ca.category)
  categoryAttributes: Relation<CategoryAttribute[]>;

  @OneToMany(() => PromotionApplicability, (pa) => pa.category)
  promotionApplicabilities: Relation<PromotionApplicability[]>;
}
