import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { InventoryDailySnapshot } from './inventory-daily-snapshot.entity';
import { ProductVariantInventory } from 'src/inventory/entities/product-variant-inventory.entity';

@Injectable()
export class InventoryDailySnapshotService {

    constructor(
        @InjectRepository(InventoryDailySnapshot)
        private snapshotRepo: Repository<InventoryDailySnapshot>,
    ) { }

    async updateSnapshot(
        manager: EntityManager,
        data: {
            variantId: number
            warehouseId: number
            importQty?: number
            exportQty?: number
            stockBefore?: number
        }
    ) {

        const today = new Date().toISOString().slice(0, 10);

        let snapshot = await manager.findOne(InventoryDailySnapshot, {
            where: {
                snapshotDate: today as any,
                variantId: data.variantId,
                warehouseId: data.warehouseId,
            },
        });

        if (!snapshot) {

            const inventory: ProductVariantInventory | null =
                await manager.findOne(ProductVariantInventory, {
                    where: {
                        variantId: data.variantId,
                        warehouseId: data.warehouseId,
                    },
                });
            if (!snapshot) {

                snapshot = manager.create(InventoryDailySnapshot, {
                    snapshotDate: today as any,
                    variantId: data.variantId,
                    warehouseId: data.warehouseId,
                    openingStock: data.stockBefore ?? 0,
                    importQty: 0,
                    exportQty: 0
                })
            }

        }

        if (data.importQty) {
            snapshot.importQty += data.importQty
        }

        if (data.exportQty) {
            snapshot.exportQty += data.exportQty
        }

        snapshot.closingStock =
            snapshot.openingStock +
            snapshot.importQty -
            snapshot.exportQty

        return manager.save(snapshot)
    }
    async findAll() {

        return this.snapshotRepo.find({
            relations: ['warehouse', 'variant'],
            order: {
                snapshotDate: 'DESC',
            },
        });

    }

    async findByDate(date: string) {

        return this.snapshotRepo.find({
            where: { snapshotDate: date as any },
            relations: ['warehouse', 'variant'],
        });

    }

    async findByWarehouse(warehouseId: number) {

        return this.snapshotRepo.find({
            where: { warehouseId },
            relations: ['variant'],
            order: {
                snapshotDate: 'DESC',
            },
        });

    }

    async findByVariant(variantId: number) {

        return this.snapshotRepo.find({
            where: { variantId },
            relations: ['warehouse'],
            order: {
                snapshotDate: 'DESC',
            },
        });

    }
}