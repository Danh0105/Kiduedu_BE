import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('inventory_batches')
export class InventoryBatch extends AuditEntity {
  @PrimaryGeneratedColumn()
  batch_id: number;

  @Column({ name: 'product_detail_id' })
  variant_id: number;

  @Column({ nullable: true })
  receipt_item_id: number;

  @Column('numeric', { precision: 12, scale: 2 })
  unit_cost: number;

  @Column()
  quantity: number;

  @Column()
  remaining_quantity: number;
}
