import {
    Injectable,
    BadRequestException,
    ForbiddenException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import { DataSource, Repository } from 'typeorm';

import { InventoryTransfer } from './entities/inventory-transfer.entity';
import { InventoryTransferItem } from './entities/inventory-transfer-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';

import { CreateTransferDto } from './dto/create-transfer.dto';
import { InventoryTransactionService } from 'src/inventory-transactions/inventory-transaction.service';

@Injectable()
export class InventoryTransferService {

    constructor(
        @InjectRepository(InventoryTransfer)
        private transferRepo: Repository<InventoryTransfer>,

        @InjectRepository(InventoryTransferItem)
        private itemRepo: Repository<InventoryTransferItem>,

        @InjectRepository(ProductVariantInventory)
        private inventoryRepo: Repository<ProductVariantInventory>,

        private transactionService: InventoryTransactionService,
        private dataSource: DataSource,
    ) { }

    async createTransfer(dto: CreateTransferDto, userId: number) {

        if (dto.fromWarehouse === dto.toWarehouse) {
            throw new BadRequestException(
                'Kho chuyển và kho nhận không được giống nhau',
            );
        }

        return this.dataSource.transaction(async manager => {

            const transfer = manager.create(InventoryTransfer, {
                transferCode: dto.transferCode,
                fromWarehouse: dto.fromWarehouse,
                toWarehouse: dto.toWarehouse,
                transferDate: new Date(),
                createdById: userId,
                status: 'IN_TRANSIT',
                note: dto.note
            })

            await manager.save(transfer)

            for (const item of dto.items) {

                const sourceInventory = await manager
                    .createQueryBuilder(ProductVariantInventory, 'inv')
                    .setLock('pessimistic_write')
                    .where('inv.variant_id = :variantId', { variantId: item.variantId })
                    .andWhere('inv.warehouse_id = :warehouseId', { warehouseId: dto.fromWarehouse })
                    .getOne()

                if (!sourceInventory || sourceInventory.stockQuantity < item.quantity) {
                    throw new BadRequestException(
                        `Không đủ tồn kho cho sản phẩm ${item.variantId}`
                    )
                }

                const beforeStock = sourceInventory.stockQuantity

                sourceInventory.stockQuantity -= item.quantity
                await manager.save(sourceInventory)

                const transferItem = manager.create(InventoryTransferItem, {
                    transferId: transfer.transferId,
                    variantId: item.variantId,
                    quantity: item.quantity
                })

                await manager.save(transferItem)

                await this.transactionService.log(manager, {
                    variantId: item.variantId,
                    warehouseId: dto.fromWarehouse,
                    transactionType: 'TRANSFER_OUT',
                    referenceType: 'TRANSFER',
                    referenceId: transfer.transferId,
                    quantity: -item.quantity,
                    stockBefore: beforeStock,
                    stockAfter: sourceInventory.stockQuantity
                })

            }

            return transfer
        })
    }
    async receiveTransfer(transferCode: string, user) {

        return this.dataSource.transaction(async manager => {

            const transfer = await manager.findOne(InventoryTransfer, {
                where: { transferCode },
                relations: ['items']
            })

            if (!transfer) {
                throw new BadRequestException('Phiếu chuyển không tồn tại')
            }

            /**
             * kiểm tra nhân viên thuộc kho nhận
             */
            if (user.warehouseId !== transfer.toWarehouse) {
                throw new ForbiddenException(
                    'Bạn không thuộc kho nhận hàng'
                )
            }

            if (transfer.status === 'RECEIVED') {
                throw new BadRequestException('Phiếu đã nhận')
            }

            for (const item of transfer.items) {

                let inventory = await manager.findOne(ProductVariantInventory, {
                    where: {
                        variantId: item.variantId,
                        warehouseId: transfer.toWarehouse
                    }
                })

                if (!inventory) {

                    inventory = manager.create(ProductVariantInventory, {
                        variantId: item.variantId,
                        warehouseId: transfer.toWarehouse,
                        stockQuantity: 0
                    })

                }

                const beforeStock = inventory.stockQuantity

                inventory.stockQuantity += item.quantity

                await manager.save(inventory)

                await this.transactionService.log(manager, {
                    variantId: item.variantId,
                    warehouseId: transfer.toWarehouse,
                    transactionType: 'TRANSFER_IN',
                    referenceType: 'TRANSFER',
                    referenceId: transfer.transferId,
                    quantity: item.quantity,
                    stockBefore: beforeStock,
                    stockAfter: inventory.stockQuantity
                })

            }

            transfer.status = 'RECEIVED'
            transfer.receivedById = user.id
            transfer.receivedAt = new Date()

            await manager.save(transfer)

            return transfer

        })

    }
    async findAll() {

        return this.transferRepo.find({
            relations: [
                'fromWarehouseRelation',
                'toWarehouseRelation',
            ],
            order: {
                transferDate: 'DESC',
            },
        });
    }

    async findOne(id: number) {

        return this.transferRepo.findOne({
            where: { transferId: id },
            relations: [
                'items',
                'fromWarehouseRelation',
                'toWarehouseRelation',
            ],
        });
    }
}