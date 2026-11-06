import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { InventoryBatch } from './inventory-batch.entity';
import { CreateInventoryBatchDto } from './dto/create-inventory-batch.dto';
import { UpdateInventoryBatchDto } from './dto/update-inventory-batch.dto';

@Injectable()
export class InventoryBatchService {
    constructor(
        @InjectRepository(InventoryBatch)
        private repo: Repository<InventoryBatch>,
    ) { }

    async create(dto: CreateInventoryBatchDto) {
        const batch = this.repo.create({
            ...dto,
            remaining_quantity: dto.quantity, // auto set
        });

        return this.repo.save(batch);
    }

    findAll() {
        return this.repo.find({
            order: { created_at: 'DESC' },
        });
    }

    async findOne(id: number) {
        const batch = await this.repo.findOne({
            where: { batch_id: id },
        });

        if (!batch) throw new NotFoundException('Batch not found');
        return batch;
    }

    async update(id: number, dto: UpdateInventoryBatchDto) {
        const batch = await this.findOne(id);

        Object.assign(batch, dto);
        return this.repo.save(batch);
    }

    async remove(id: number) {
        const batch = await this.findOne(id);
        return this.repo.remove(batch);
    }

    // 🔥 dùng cho xuất kho FIFO
    async getAvailableBatches(variantId: number) {
        return this.repo.find({
            where: {
                variant_id: variantId,
            },
            order: {
                created_at: 'ASC', // FIFO
            },
        });
    }
}