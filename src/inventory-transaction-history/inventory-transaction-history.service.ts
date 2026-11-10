import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryTransactionHistory } from './inventory-transaction-history.entity';

@Injectable()
export class InventoryTransactionHistoryService {
  constructor(private readonly dataSource: DataSource) {}

  async create(
    data: {
      type: string;
      variantId: number;
      warehouseId: number;
      quantity: number;
      referenceId?: number | null;
      referenceType?: string | null;
      note?: string | null;
    },
    manager?: EntityManager,
  ): Promise<InventoryTransactionHistory> {
    const repo = manager
      ? manager.getRepository(InventoryTransactionHistory)
      : this.dataSource.getRepository(InventoryTransactionHistory);
    return repo.save(
      repo.create({
        ...data,
        referenceId: data.referenceId ?? null,
        referenceType: data.referenceType ?? null,
        note: data.note ?? null,
      }),
    );
  }
}
