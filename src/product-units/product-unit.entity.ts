import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('product_units')
export class ProductUnit {
  @PrimaryGeneratedColumn({ name: 'unit_id' })
  unitId: number;

  @Column({ name: 'unit_name', type: 'varchar', length: 100 })
  unitName: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;
}
