import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('warehouses')
export class Warehouse extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'warehouse_id' })
  warehouseId: number;

  @Column({ length: 20, unique: true, name: 'warehouse_code' })
  warehouseCode: string;

  @Column({ length: 100, name: 'warehouse_name' })
  warehouseName: string;

  @Column({ type: 'text', nullable: true, name: 'address' })
  address: string;
}
