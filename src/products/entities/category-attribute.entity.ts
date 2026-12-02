import type { Relation } from 'typeorm';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Category } from '../../categories/entities/category.entity';
import { Attribute } from './attribute.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

/** Thuộc tính nào áp cho danh mục nào, và vai trò của nó trong sản phẩm thuộc danh mục đó. */
@Entity('category_attributes')
export class CategoryAttribute extends AuditEntity {
  @PrimaryColumn({ name: 'category_id' })
  category_id: number;

  @PrimaryColumn({ name: 'attribute_id' })
  attribute_id: number;

  /** Trục tạo SKU (vd Màu, Size) — phải là SELECT; mỗi product detail có đúng 1 giá trị, tổ hợp không trùng. */
  @Column({ name: 'is_variant_axis', type: 'boolean', default: false })
  isVariantAxis: boolean;

  @Column({ name: 'is_required', type: 'boolean', default: false })
  isRequired: boolean;

  /** Cho phép lọc ở storefront. */
  @Column({ name: 'is_filterable', type: 'boolean', default: false })
  isFilterable: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  /** Nhóm hiển thị (vd "Thông số kỹ thuật"). */
  @Column({ name: 'group_name', type: 'varchar', length: 100, nullable: true })
  groupName: string | null;

  @ManyToOne(() => Category, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category>;

  @ManyToOne(() => Attribute, (a) => a.categoryAttributes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'attribute_id' })
  attribute: Relation<Attribute>;
}
