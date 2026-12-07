import type { Relation } from 'typeorm';
import { InventoryReceipt } from 'src/inventory-receipt/entities/inventory-receipt.entity';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('suppliers')
export class Supplier extends AuditEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'supplier_id' })
  supplierId: string;

  @Column({ name: 'supplier_name', length: 255 })
  supplierName: string;

  @Column({ length: 20, nullable: true })
  phone: string;

  @Column({ length: 255, nullable: true })
  email: string;

  @Column({ type: 'text', nullable: true })
  address: string;

  @Column({ type: 'text', nullable: true })
  note: string;

  @OneToMany(() => InventoryReceipt, (receipt) => receipt.supplier)
  receipts: Relation<InventoryReceipt[]>;
}
