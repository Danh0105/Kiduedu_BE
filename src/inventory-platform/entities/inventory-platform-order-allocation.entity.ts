import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('inventory_platform_order_allocations')
export class InventoryPlatformOrderAllocation {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Index()
  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @Column({ name: 'product_detail_id', type: 'int' })
  variantId: number;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ name: 'warehouse_id', type: 'int' })
  warehouseId: number;

  @Column({ name: 'platform_batch_id', type: 'varchar', length: 64, nullable: true })
  platformBatchId: string | null;

  @Column({ name: 'unit_cost', type: 'numeric', precision: 18, scale: 2, nullable: true })
  unitCost: string | null;

  @Column({ name: 'legacy_deducted', type: 'boolean', default: false })
  legacyDeducted: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
