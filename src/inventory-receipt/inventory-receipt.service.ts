import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { InventoryReceipt } from './entities/inventory-receipt.entity';
import { InventoryReceiptItem } from './entities/inventory-receipt-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';
import { InventoryTransactionService } from '../inventory-transactions/inventory-transaction.service';

import { CreateReceiptDto } from './dto/create-receipt.dto';
import { ReceiptQueryDto } from './dto/receipt-query.dto';
import { InventoryDailySnapshotService } from 'src/inventory-daily-snapshot/inventory-daily-snapshot.service';
import { InventoryPlatformService } from 'src/inventory-platform/inventory-platform.service';
import { DocumentNumberService } from 'src/common/document-number/document-number.service';

@Injectable()
export class InventoryReceiptService {
  constructor(
    @InjectRepository(InventoryReceipt)
    private receiptRepo: Repository<InventoryReceipt>,

    private transactionService: InventoryTransactionService,
    private snapshotService: InventoryDailySnapshotService,

    private dataSource: DataSource,
    private readonly platform: InventoryPlatformService,
    private readonly docNumbers: DocumentNumberService,
  ) {}
  async createReceipt(dto: CreateReceiptDto, idempotencyKey?: string, actorId?: number | null) {
    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('Items must be a non-empty array');
    }
    if (this.platform.enabled) {
      return this.platform.createReceipt(dto, idempotencyKey, { id: actorId });
    }

    return this.dataSource.transaction(async (manager) => {
      const receipt = manager.create(InventoryReceipt, {
        receiptCode: await this.docNumbers.next('receipt', manager),
        reasonCode: dto.reasonCode ?? 'PURCHASE',
        referenceType: dto.referenceNo ? (dto.referenceType ?? 'OTHER') : null,
        referenceNo: dto.referenceNo?.trim() || null,
        warehouseId: dto.warehouseId,
        supplierId: dto.supplierId,
        note: dto.note,
        receiptDate: new Date(),
      });

      await manager.save(receipt);

      let totalAmount = 0;

      for (const item of [...dto.items].sort((left, right) => left.variantId - right.variantId)) {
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
        await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [
          dto.warehouseId,
          item.variantId,
        ]);
        let inventory = await manager.findOne(ProductVariantInventory, {
          where: {
            variantId: item.variantId,
            warehouseId: dto.warehouseId,
          },
          lock: { mode: 'pessimistic_write' },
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
        await this.snapshotService.updateSnapshot(manager, {
          variantId: item.variantId,
          warehouseId: dto.warehouseId,
          importQty: item.quantity,
          stockBefore: beforeStock,
        });
      }

      receipt.totalAmount = totalAmount;

      await manager.save(receipt);

      return receipt;
    });
  }

  async findAll(filter: ReceiptQueryDto = {}) {
    const {
      page = 1,
      limit = 20,
      warehouseId,
      supplierId,
      type,
      q,
      fromDate,
      toDate,
      minTotal,
      maxTotal,
    } = filter;

    const query = this.receiptRepo
      .createQueryBuilder('receipt')
      .leftJoinAndSelect('receipt.supplier', 'supplier');

    if (warehouseId) query.andWhere('receipt.warehouseId = :warehouseId', { warehouseId });
    if (supplierId) query.andWhere('receipt.supplierId = :supplierId', { supplierId });
    if (type) query.andWhere('receipt.type = :type', { type });
    if (q?.trim()) {
      query.andWhere('(receipt.receiptCode ILIKE :q OR supplier.supplierName ILIKE :q)', {
        q: `%${q.trim()}%`,
      });
    }
    const receiptDay =
      "COALESCE(receipt.receipt_date, (receipt.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)";
    if (fromDate) query.andWhere(`${receiptDay} >= :fromDate`, { fromDate });
    if (toDate) query.andWhere(`${receiptDay} <= :toDate`, { toDate });
    if (minTotal !== undefined) query.andWhere('receipt.totalAmount >= :minTotal', { minTotal });
    if (maxTotal !== undefined) query.andWhere('receipt.totalAmount <= :maxTotal', { maxTotal });

    query
      .orderBy('receipt.createdAt', 'DESC')
      .addOrderBy('receipt.receiptId', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await query.getManyAndCount();

    return {
      data,
      total,
      totalPages: Math.ceil(total / limit),
      page,
    };
  }

  async findOne(id: number) {
    const receipt = await this.receiptRepo.findOne({
      where: { receiptId: id },
      relations: { warehouse: true, supplier: true, items: { variant: { product: true } } },
    });
    if (!receipt) throw new NotFoundException('Không tìm thấy phiếu kho');
    return receipt;
  }
}
