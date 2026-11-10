import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { Warehouse } from 'src/warehouse/warehouse.entity';
import { InventoryTransferItem } from './inventory-transfer-item.entity';
@Entity('inventory_transfers')
export class InventoryTransfer {
  @PrimaryGeneratedColumn({ name: 'transfer_id' }) transferId: number;
  @Column({ name: 'transfer_code', unique: true }) transferCode: string;
  @Column({ name: 'transfer_date', type: 'timestamptz' }) transferDate: Date;
  @Column({ type: 'text', nullable: true }) note?: string;
  @Column({ name: 'from_warehouse' }) fromWarehouse: number;
  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'from_warehouse' })
  fromWarehouseRelation: Relation<Warehouse>;
  @Column({ name: 'to_warehouse' }) toWarehouse: number;
  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'to_warehouse' })
  toWarehouseRelation: Relation<Warehouse>;
  @Column({ default: 'IN_TRANSIT' }) status: string;
  @Column({ name: 'created_by_id', type: 'int', nullable: true }) createdById: number;
  @Column({ name: 'received_by_id', type: 'int', nullable: true }) receivedById: number;
  @Column({ name: 'received_at', type: 'timestamptz', nullable: true }) receivedAt: Date;
  @OneToMany(() => InventoryTransferItem, (i) => i.transfer) items: Relation<
    InventoryTransferItem[]
  >;
}
