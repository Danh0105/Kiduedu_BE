import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Khớp UNIT_DIMENSIONS của Inventory Platform. */
export const UNIT_DIMENSIONS = [
  'COUNT',
  'MASS',
  'VOLUME',
  'LENGTH',
  'AREA',
  'PACKAGING',
  'OTHER',
] as const;
export type UnitDimension = (typeof UNIT_DIMENSIONS)[number];

/** Đơn vị tính (Cái, Hộp, Thùng, Kg…). `code` là mã đơn vị gửi sang Inventory Platform (baseUnit). */
@Entity('product_units')
export class ProductUnit {
  @PrimaryGeneratedColumn({ name: 'unit_id' })
  unitId: number;

  @Column({ type: 'varchar', length: 32, unique: true })
  code: string;

  @Column({ name: 'name', type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 16, default: 'COUNT' })
  dimension: UnitDimension;

  /** Cho phép số lượng lẻ (kg, lít). Đơn vị của hàng SERIAL phải là false. */
  @Column({ name: 'allows_fraction', type: 'boolean', default: false })
  allowsFraction: boolean;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'smallint', default: 1 })
  status: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
