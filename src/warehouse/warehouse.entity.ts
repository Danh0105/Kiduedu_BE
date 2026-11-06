import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

@Entity('warehouses')
export class Warehouse {

    @PrimaryGeneratedColumn({ name: 'warehouse_id' })

    warehouseId: number;

    @Column({ length: 20, unique: true, name: 'warehouse_code' })
    warehouseCode: string;

    @Column({ length: 100, name: 'warehouse_name' })
    warehouseName: string;

    @Column({ type: 'text', nullable: true, name: 'address' })
    address: string;

    @CreateDateColumn()
    created_at: Date;
}