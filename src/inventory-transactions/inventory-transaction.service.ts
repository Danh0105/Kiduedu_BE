import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { InventoryTransaction } from './entities/inventory-transaction.entity';

@Injectable()
export class InventoryTransactionService {

    constructor(
        @InjectRepository(InventoryTransaction)
        private transactionRepo: Repository<InventoryTransaction>,
    ) { }
    async findAll() {

        return this.transactionRepo.find({
            relations: ['variant', 'warehouse'],
            order: { createdAt: 'DESC' },
        });

    }

    async findOne(id: number) {

        return this.transactionRepo.findOne({
            where: { transactionId: id },
            relations: ['variant', 'warehouse'],
        });

    }
    async logTransaction(data: Partial<InventoryTransaction>) {

        const transaction = this.transactionRepo.create(data);

        return this.transactionRepo.save(transaction);
    }

    async findByVariant(variantId: number) {

        return this.transactionRepo.find({
            where: { variantId },
            order: { createdAt: 'DESC' },
        });
    }

    async findByWarehouse(warehouseId: number) {

        return this.transactionRepo.find({
            where: { warehouseId },
            order: { createdAt: 'DESC' },
        });
    }
    async log(manager: EntityManager, data: Partial<InventoryTransaction>) {

        const transaction = manager.create(InventoryTransaction, data);

        return manager.save(transaction);

    }
}