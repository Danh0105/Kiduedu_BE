import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ProductVariantInventory } from './entities/product-variant-inventory.entity';
import { InventoryReceipt } from '../inventory-receipt/entities/inventory-receipt.entity';
import { InventoryReceiptItem } from '../inventory-receipt/entities/inventory-receipt-item.entity';
import { InventoryTransaction } from '../inventory-transactions/entities/inventory-transaction.entity';

export interface InventoryMovement {
  type: 'import' | 'export';
  date: Date;
  warehouseId?: number;
  supplierId?: string | null;
  referenceNo?: string;
  note?: string;
  items: { variantId: number; quantity: number; unitCost: number }[];
}
@Injectable()
export class InventoryService {
  constructor(private readonly dataSource: DataSource) {}
  async create(dto: InventoryMovement, transactionManager?: EntityManager) {
    if (!['import', 'export'].includes(dto.type) || !dto.items.length) {
      throw new BadRequestException('Invalid inventory movement');
    }
    const execute = async (manager: EntityManager) => {
      const receipt = manager.create(InventoryReceipt, {
        receiptCode: `${dto.type.toUpperCase()}-${randomUUID()}`,
        receiptDate: dto.date,
        type: dto.type,
        warehouseId: dto.warehouseId,
        supplierId: dto.supplierId ?? null,
        referenceNo: dto.referenceNo,
        note: dto.note,
        totalAmount: 0,
      });
      // Resolve an omitted warehouse only when there is exactly one possible location.
      let warehouseId = dto.warehouseId;
      if (!warehouseId) {
        const locations = await manager.find(ProductVariantInventory, {
          where: { variantId: dto.items[0].variantId },
        });
        if (locations.length !== 1)
          throw new BadRequestException(
            'warehouseId is required when inventory has zero or multiple locations',
          );
        warehouseId = locations[0].warehouseId;
      }
      receipt.warehouseId = warehouseId;
      await manager.save(receipt);
      let total = 0;
      for (const item of [...dto.items].sort((a, b) => a.variantId - b.variantId)) {
        if (
          !Number.isInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isFinite(item.unitCost) ||
          item.unitCost < 0
        ) {
          throw new BadRequestException('Quantity must be positive and unitCost non-negative');
        }
        // Serialize both existing and newly created inventory rows in this transaction.
        await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [warehouseId, item.variantId]);
        let inventory = await manager.findOne(ProductVariantInventory, {
          where: { warehouseId, variantId: item.variantId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!inventory)
          inventory = manager.create(ProductVariantInventory, {
            warehouseId,
            variantId: item.variantId,
            stockQuantity: 0,
            safetyStock: 0,
          });
        const before = inventory.stockQuantity;
        const delta = dto.type === 'import' ? item.quantity : -item.quantity;
        if (before + delta < 0)
          throw new BadRequestException(`Insufficient stock for variant ${item.variantId}`);
        inventory.stockQuantity += delta;
        await manager.save(inventory);
        const lineTotal = item.quantity * item.unitCost;
        total += lineTotal;
        await manager.save(
          manager.create(InventoryReceiptItem, {
            receiptId: receipt.receiptId,
            ...item,
            lineTotal,
          }),
        );
        await manager.save(
          manager.create(InventoryTransaction, {
            variantId: item.variantId,
            warehouseId,
            transactionType: dto.type === 'import' ? 'IMPORT' : 'EXPORT',
            referenceType: 'RECEIPT',
            referenceId: receipt.receiptId,
            quantity: delta,
            stockBefore: before,
            stockAfter: inventory.stockQuantity,
          }),
        );
      }
      receipt.totalAmount = total;
      return manager.save(receipt);
    };
    return transactionManager ? execute(transactionManager) : this.dataSource.transaction(execute);
  }
}
