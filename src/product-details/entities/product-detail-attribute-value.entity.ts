import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Attribute } from 'src/products/entities/attribute.entity';
import { AttributeOption } from 'src/products/entities/attribute-option.entity';
import { ProductDetail } from './product-detail.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

/**
 * EAV: giá trị của một thuộc tính cho một product detail.
 * Đúng một cột value_* có giá trị theo attributes.data_type; MULTI_SELECT = nhiều dòng (mỗi option một dòng).
 */
@Entity('product_detail_attribute_values')
@Index(['productDetailId'])
@Index(['attributeId', 'optionId'])
@Index(['attributeId', 'valueNumber'])
export class ProductDetailAttributeValue extends AuditEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'product_detail_id', type: 'int' })
  productDetailId: number;

  @Column({ name: 'attribute_id', type: 'int' })
  attributeId: number;

  @Column({ name: 'option_id', type: 'int', nullable: true })
  optionId: number | null;

  @Column({ name: 'value_text', type: 'text', nullable: true })
  valueText: string | null;

  @Column({ name: 'value_number', type: 'numeric', precision: 18, scale: 4, nullable: true })
  valueNumber: string | null;

  @Column({ name: 'value_boolean', type: 'boolean', nullable: true })
  valueBoolean: boolean | null;

  @Column({ name: 'value_date', type: 'date', nullable: true })
  valueDate: string | null;

  @ManyToOne(() => ProductDetail, (d) => d.attributeValues, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_detail_id' })
  productDetail: Relation<ProductDetail>;

  @ManyToOne(() => Attribute, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'attribute_id' })
  attribute: Relation<Attribute>;

  @ManyToOne(() => AttributeOption, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'option_id' })
  option?: Relation<AttributeOption | null>;
}
