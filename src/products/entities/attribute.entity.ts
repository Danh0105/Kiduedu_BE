import type { Relation } from 'typeorm';
import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CategoryAttribute } from './category-attribute.entity';
import { AttributeOption } from './attribute-option.entity';

export const ATTRIBUTE_DATA_TYPES = [
  'TEXT',
  'NUMBER',
  'BOOLEAN',
  'DATE',
  'SELECT',
  'MULTI_SELECT',
] as const;
export type AttributeDataType = (typeof ATTRIBUTE_DATA_TYPES)[number];

/** Định nghĩa thuộc tính EAV (vd: color "Màu sắc" SELECT; power "Công suất" NUMBER, unit W). */
@Entity('attributes')
export class Attribute {
  @PrimaryGeneratedColumn({ name: 'attribute_id' })
  attributeId: number;

  /** Mã bất biến dùng trong API/lọc (vd: color, size, power). */
  @Column({ type: 'varchar', length: 64, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  name: string;

  @Column({ name: 'data_type', type: 'varchar', length: 16, default: 'TEXT' })
  dataType: AttributeDataType;

  @Column({ type: 'varchar', length: 20, nullable: true })
  unit: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  /** 1 = đang dùng, 0 = ngừng dùng (không xoá khi đã có giá trị). */
  @Column({ type: 'smallint', default: 1 })
  status: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;

  @OneToMany(() => AttributeOption, (o) => o.attribute)
  options?: Relation<AttributeOption[]>;

  @OneToMany(() => CategoryAttribute, (ca) => ca.attribute)
  categoryAttributes?: Relation<CategoryAttribute[]>;
}
