import type { Relation } from 'typeorm';
import { Warehouse } from 'src/warehouse/warehouse.entity';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { InventoryReceiptItem } from 'src/inventory-receipt/entities/inventory-receipt-item.entity';
import { Supplier } from 'src/supplier/supplier.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('inventory_receipts')
export class InventoryReceipt extends AuditEntity {
  @Column({ name: 'warehouse_id', type: 'int', nullable: true })
  warehouseId: number;
  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'warehouse_id' })
  warehouse: Relation<Warehouse>;
  @Column({ type: 'varchar', default: 'import' })
  type: 'import' | 'export';

  @PrimaryGeneratedColumn({
    type: 'bigint',
    name: 'receipt_id',
  })
  receiptId: number;

  @Column('varchar', {
    name: 'receipt_code',
    length: 50,
  })
  receiptCode: string;

  @Column('date', {
    name: 'receipt_date',
    nullable: true,
  })
  receiptDate: Date | null; // hoặc Date

  @Column('uuid', {
    name: 'supplier_id',
    nullable: true,
  })
  supplierId: string | null;

  @Column('varchar', {
    name: 'reference_no',
    length: 100,
    nullable: true,
  })
  referenceNo?: string | null;

  /** PURCHASE | CUSTOMER_RETURN | OTHER */
  @Column('varchar', { name: 'reason_code', length: 32, nullable: true })
  reasonCode?: string | null;

  /** ORDER | PURCHASE_ORDER | OTHER */
  @Column('varchar', { name: 'reference_type', length: 32, nullable: true })
  referenceType?: string | null;

  @Column('text', {
    name: 'note',
    nullable: true,
  })
  note?: string | null;

  @Column('numeric', {
    name: 'total_amount',
    precision: 18,
    scale: 2,
    default: 0,
  })
  totalAmount: number | null;

  // trong InventoryReceipt
  @OneToMany(() => InventoryReceiptItem, (item) => item.receipt)
  items: Relation<InventoryReceiptItem[]>;

  // trong InventoryReceipt entity
  @ManyToOne(() => Supplier, (s) => s.receipts)
  @JoinColumn({ name: 'supplier_id', referencedColumnName: 'supplierId' })
  supplier: Relation<Supplier>;
}
