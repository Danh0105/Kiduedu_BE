import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Attribute } from './attribute.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

/** Giá trị chọn sẵn của thuộc tính SELECT/MULTI_SELECT (vd: Màu sắc → Đỏ, Xanh). */
@Entity('attribute_options')
@Index('uq_attribute_options_value', ['attributeId', 'value'], { unique: true })
export class AttributeOption extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'option_id' })
  optionId: number;

  @Column({ name: 'attribute_id', type: 'int' })
  attributeId: number;

  /** Mã giá trị (vd: red). */
  @Column({ type: 'varchar', length: 100 })
  value: string;

  /** Nhãn hiển thị (vd: Đỏ). */
  @Column({ type: 'varchar', length: 100 })
  label: string;

  @Column({ name: 'color_hex', type: 'varchar', length: 9, nullable: true })
  colorHex: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ type: 'smallint', default: 1 })
  status: number;

  @ManyToOne(() => Attribute, (a) => a.options, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'attribute_id' })
  attribute: Relation<Attribute>;
}
