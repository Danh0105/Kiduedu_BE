import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { Product } from '../../products/entities/product.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

/**
 * Cây danh mục trong một bảng: parent_category_id NULL = gốc, khác NULL = danh mục con.
 * sort_order = thứ tự giữa các danh mục cùng cha.
 */
@Entity('categories')
export class Category extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'category_id' })
  categoryId: number;

  @Column({ name: 'category_name', length: 100 })
  categoryName: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'parent_category_id', type: 'int', nullable: true })
  parentCategoryId: number | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @ManyToOne(() => Category, (category) => category.children, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'parent_category_id' })
  parent: Relation<Category | null>;

  @OneToMany(() => Category, (category) => category.parent)
  children: Relation<Category[]>;

  @OneToMany(() => Product, (product) => product.category)
  products: Relation<Product[]>;
}
