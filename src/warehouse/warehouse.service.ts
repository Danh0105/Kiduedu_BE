import { ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Warehouse } from './warehouse.entity';
import { QueryFailedError } from 'typeorm';
@Injectable()
export class WarehouseService {
    constructor(
        @InjectRepository(Warehouse)
        private warehouseRepo: Repository<Warehouse>,
    ) { }

    async create(data: Partial<Warehouse>): Promise<Warehouse> {
        try {
            const warehouse = this.warehouseRepo.create(data);
            return await this.warehouseRepo.save(warehouse);
        } catch (error) {

            if (error instanceof QueryFailedError) {
                const pgError: any = error;

                // duplicate key
                if (pgError.code === '23505') {
                    throw new ConflictException('Warehouse code already exists');
                }
            }

            throw new InternalServerErrorException('Cannot create warehouse');
        }
    }

    async findAll(): Promise<Warehouse[]> {
        return this.warehouseRepo.find({
            order: { warehouseId: 'ASC' },
        });
    }

    async findOne(id: number): Promise<Warehouse> {
        const warehouse = await this.warehouseRepo.findOne({
            where: { warehouseId: id },
        });

        if (!warehouse) {
            throw new NotFoundException('Warehouse not found');
        }

        return warehouse;
    }

    async update(id: number, data: Partial<Warehouse>): Promise<Warehouse> {
        const warehouse = await this.findOne(id);

        Object.assign(warehouse, data);

        return this.warehouseRepo.save(warehouse);
    }

    async remove(id: number) {
        const warehouse = await this.findOne(id);

        return this.warehouseRepo.remove(warehouse);
    }
}