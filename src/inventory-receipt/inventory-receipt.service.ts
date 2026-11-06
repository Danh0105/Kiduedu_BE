import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { InventoryReceipt } from './entities/inventory-receipt.entity';
import { InventoryReceiptItem } from './entities/inventory-receipt-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';
import { InventoryTransactionService } from '../inventory-transactions/inventory-transaction.service';

import { CreateReceiptDto } from './dto/create-receipt.dto';
import { InventoryDailySnapshotService } from 'src/inventory-daily-snapshot/inventory-daily-snapshot.service';

@Injectable()
export class InventoryReceiptService {

    constructor(
        @InjectRepository(InventoryReceipt)
        private receiptRepo: Repository<InventoryReceipt>,

        private transactionService: InventoryTransactionService,
        private snapshotService: InventoryDailySnapshotService,

        private dataSource: DataSource,
    ) { }
    private generateReceiptCode() {
        const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const random = Math.floor(1000 + Math.random() * 9000);
        return `RC${date}${random}`;
    }
    async createReceipt(dto: CreateReceiptDto) {

        if (!Array.isArray(dto.items) || dto.items.length === 0) {
            throw new BadRequestException('Items must be a non-empty array');
        }

        return this.dataSource.transaction(async manager => {

            const receipt = manager.create(InventoryReceipt, {
                receiptCode: dto.receiptCode || this.generateReceiptCode(),
                warehouseId: dto.warehouseId,
                supplierId: dto.supplierId,
                note: dto.note,
                receiptDate: new Date(),
            });

            await manager.save(receipt);

            let totalAmount = 0;

            for (const item of dto.items) {

                const lineTotal = item.quantity * item.unitCost;

                const receiptItem = manager.create(InventoryReceiptItem, {
                    receiptId: receipt.receiptId,
                    variantId: item.variantId,
                    quantity: item.quantity,
                    unitCost: item.unitCost,
                    lineTotal,
                });

                await manager.save(receiptItem);

                totalAmount += lineTotal;

                /**
                 * Lấy tồn kho
                 */
                let inventory = await manager.findOne(ProductVariantInventory, {
                    where: {
                        variantId: item.variantId,
                        warehouseId: dto.warehouseId,
                    },
                });

                let beforeStock = 0;

                /**
                 * Nếu chưa có tồn kho → tạo mới
                 */
                if (!inventory) {
                    inventory = manager.create(ProductVariantInventory, {
                        variantId: item.variantId,
                        warehouseId: dto.warehouseId,
                        stockQuantity: 0,
                    });
                } else {
                    beforeStock = inventory.stockQuantity;
                }

                /**
                 * Cộng tồn kho
                 */
                inventory.stockQuantity += item.quantity;

                await manager.save(inventory);

                /**
                 * Log transaction (nếu có service)
                 */
                await this.transactionService.log(manager, {
                    variantId: item.variantId,
                    warehouseId: dto.warehouseId,
                    transactionType: 'IMPORT',
                    referenceType: 'RECEIPT',
                    referenceId: receipt.receiptId,
                    quantity: item.quantity,
                    stockBefore: beforeStock,
                    stockAfter: inventory.stockQuantity,
                });
            }

            receipt.totalAmount = totalAmount;

            await manager.save(receipt);

            return receipt;
        });
    }

    async findAll(filter?: { warehouseId?: number, page?: number, limit?: number }) {

        const page = Number(filter?.page) || 1;
        const limit = Number(filter?.limit) || 20;

        const query = this.receiptRepo.createQueryBuilder('receipt')
            .leftJoinAndSelect('receipt.supplier', 'supplier');

        if (filter?.warehouseId) {
            query.andWhere('receipt.warehouseId = :warehouseId', {
                warehouseId: filter.warehouseId,
            });
        }

        query.skip((page - 1) * limit).take(limit);

        const [data, total] = await query.getManyAndCount();

        return {
            data,
            total,
            totalPages: Math.ceil(total / limit),
            page,
        };
    }

    async findOne(id: number) {
        return this.receiptRepo.findOne({
            where: { receiptId: id },
            relations: ['warehouse', 'items'],
        });
    }

}