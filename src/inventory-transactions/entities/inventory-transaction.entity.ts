import type { Relation } from 'typeorm';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { Warehouse } from 'src/warehouse/warehouse.entity';
@Entity('inventory_transactions')
export class InventoryTransaction {
  @PrimaryGeneratedColumn({ name: 'transaction_id' }) transactionId: number;
  @Column({ name: 'product_detail_id' }) variantId: number;
  @Column({ name: 'warehouse_id' }) warehouseId: number;
  @Column({ name: 'transaction_type' }) transactionType: string;
  @Column({ name: 'reference_type' }) referenceType: string;
  @Column({ name: 'reference_id', type: 'bigint' }) referenceId: number;
  @Column({ type: 'int' }) quantity: number;
  @Column({ name: 'stock_before', type: 'int' }) stockBefore: number;
  @Column({ name: 'stock_after', type: 'int' }) stockAfter: number;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @ManyToOne(() => ProductVariant)
  @JoinColumn({ name: 'product_detail_id' })
  variant: Relation<ProductVariant>;
  @ManyToOne(() => Warehouse) @JoinColumn({ name: 'warehouse_id' }) warehouse: Relation<Warehouse>;
}
