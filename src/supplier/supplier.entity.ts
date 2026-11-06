import { InventoryReceipt } from 'src/inventory-receipt/entities/inventory-receipt.entity';
import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    OneToMany,
} from 'typeorm';

@Entity('suppliers')
export class Supplier {
    @PrimaryGeneratedColumn({ name: 'supplier_id' })
    supplierId: number;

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

    @CreateDateColumn({
        name: 'created_at',
        type: 'timestamp',
        default: () => 'now()',
    })
    createdAt: Date;

    @UpdateDateColumn({
        name: 'updated_at',
        type: 'timestamp',
        default: () => 'now()',
    })
    updatedAt: Date;

    @OneToMany(() => InventoryReceipt, (receipt) => receipt.supplier)
    receipts: InventoryReceipt[];
}