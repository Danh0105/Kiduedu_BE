import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { InventoryIssue } from './entities/inventory-issue.entity';
import { InventoryIssueItem } from './entities/inventory-issue-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';

import { CreateIssueDto } from './dto/create-issue.dto';
import { InventoryTransactionService } from 'src/inventory-transactions/inventory-transaction.service';
import { InventoryDailySnapshotService } from 'src/inventory-daily-snapshot/inventory-daily-snapshot.service';

@Injectable()
export class InventoryIssueService {

    constructor(
        @InjectRepository(InventoryIssue)
        private issueRepo: Repository<InventoryIssue>,

        @InjectRepository(InventoryIssueItem)
        private itemRepo: Repository<InventoryIssueItem>,

        @InjectRepository(ProductVariantInventory)
        private inventoryRepo: Repository<ProductVariantInventory>,

        private transactionService: InventoryTransactionService,
        private snapshotService: InventoryDailySnapshotService,

        private dataSource: DataSource,
    ) { }
    generateIssueCode() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');

        const random = Math.floor(1000 + Math.random() * 9000);

        return `XK${y}${m}${d}-${random}`;
    }
    async createIssue(dto: CreateIssueDto) {

        return this.dataSource.transaction(async manager => {

            const issue = manager.create(InventoryIssue, {
                issueCode: dto.issueCode || this.generateIssueCode(),
                warehouseId: dto.warehouseId,
                issueDate: new Date(),
                note: dto.note,
            });

            await manager.save(issue);

            for (const item of dto.items) {

                /**
                 * lock tồn kho
                 */
                const inventory = await manager
                    .createQueryBuilder(ProductVariantInventory, 'inv')
                    .setLock('pessimistic_write')
                    .where('inv.variant_id = :variantId', {
                        variantId: item.variantId,
                    })
                    .andWhere('inv.warehouse_id = :warehouseId', {
                        warehouseId: dto.warehouseId,
                    })
                    .getOne();

                if (!inventory || inventory.stockQuantity < item.quantity) {
                    throw new BadRequestException(
                        `Không đủ tồn kho cho sản phẩm ${item.variantId}`,
                    );
                }

                const beforeStock = inventory.stockQuantity;

                /**
                 * trừ tồn kho
                 */
                inventory.stockQuantity -= item.quantity;

                await manager.save(inventory);

                /**
                 * lưu item
                 */
                const issueItem = manager.create(InventoryIssueItem, {
                    issueId: issue.issueId,
                    variantId: item.variantId,
                    quantity: item.quantity,
                });

                await manager.save(issueItem);

                /**
                 * log transaction
                 */
                await this.transactionService.log(manager, {

                    variantId: item.variantId,

                    warehouseId: dto.warehouseId,

                    transactionType: 'EXPORT',

                    referenceType: 'ISSUE',

                    referenceId: issue.issueId,

                    quantity: -item.quantity,

                    stockBefore: beforeStock,

                    stockAfter: inventory.stockQuantity,

                });

                /**
                 * update snapshot
                 */
                await this.snapshotService.updateSnapshot(manager, {

                    variantId: item.variantId,

                    warehouseId: dto.warehouseId,

                    exportQty: item.quantity,

                    stockBefore: beforeStock

                })
            }

            return issue;
        });
    }

    async findAll() {
        return this.issueRepo.find({
            relations: ['warehouse'],
            order: { issueDate: 'DESC' },
        });
    }

    async findOne(id: number) {
        return this.issueRepo.findOne({
            where: { issueId: id },
            relations: ['items'],
        });
    }
}