import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
} from 'typeorm';

@Entity('inventory_batches')
export class InventoryBatch {
    @PrimaryGeneratedColumn()
    batch_id: number;

    @Column()
    variant_id: number;

    @Column({ nullable: true })
    receipt_item_id: number;

    @Column('numeric', { precision: 12, scale: 2 })
    unit_cost: number;

    @Column()
    quantity: number;

    @Column()
    remaining_quantity: number;

    @CreateDateColumn({ type: 'timestamp' })
    created_at: Date;
}