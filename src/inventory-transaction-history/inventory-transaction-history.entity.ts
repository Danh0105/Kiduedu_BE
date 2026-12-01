import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

@Index(['variantId', 'warehouseId'])
@Entity('inventory_transaction_histories')
export class InventoryTransactionHistory {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'type' })
  type: string;

  @Column({ name: 'product_detail_id' })
  variantId: number;

  @Column({ name: 'warehouse_id' })
  warehouseId: number;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ name: 'reference_id', nullable: true })
  referenceId: number | null;

  @Column({ name: 'reference_type', nullable: true })
  referenceType: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
