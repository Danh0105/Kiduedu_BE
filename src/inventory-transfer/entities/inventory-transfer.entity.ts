import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { Warehouse } from 'src/warehouse/warehouse.entity';
import { InventoryTransferItem } from './inventory-transfer-item.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
@Entity('inventory_transfers')
export class InventoryTransfer extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'transfer_id' }) transferId: number;
  @Column({ name: 'transfer_code', unique: true }) transferCode: string;
  @Column({ name: 'transfer_date', type: 'timestamptz' }) transferDate: Date;
  @Column({ type: 'text', nullable: true }) note?: string;
  @Column({ name: 'reference_type', type: 'varchar', length: 32, nullable: true }) referenceType?:
    string | null;
  @Column({ name: 'reference_no', type: 'varchar', length: 100, nullable: true }) referenceNo?:
    string | null;
  @Column({ name: 'from_warehouse' }) fromWarehouse: number;
  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'from_warehouse' })
  fromWarehouseRelation: Relation<Warehouse>;
  @Column({ name: 'to_warehouse' }) toWarehouse: number;
  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'to_warehouse' })
  toWarehouseRelation: Relation<Warehouse>;
  @Column({ default: 'IN_TRANSIT' }) status: string;
  @Column({ name: 'received_by_id', type: 'int', nullable: true }) receivedById: number | null;
  @Column({ name: 'received_at', type: 'timestamptz', nullable: true }) receivedAt: Date;
  @OneToMany(() => InventoryTransferItem, (i) => i.transfer) items: Relation<
    InventoryTransferItem[]
  >;
}
