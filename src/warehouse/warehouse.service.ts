import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Warehouse } from './warehouse.entity';
import { QueryFailedError } from 'typeorm';
import { InventoryPlatformService } from 'src/inventory-platform/inventory-platform.service';
@Injectable()
export class WarehouseService {
  constructor(
    @InjectRepository(Warehouse)
    private warehouseRepo: Repository<Warehouse>,
    private readonly platform: InventoryPlatformService,
  ) {}

  async create(data: Partial<Warehouse>): Promise<Warehouse> {
    let saved: Warehouse;
    try {
      const warehouse = this.warehouseRepo.create(data);
      saved = await this.warehouseRepo.save(warehouse);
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
    if (this.platform.enabled) {
      try {
        await this.platform.onWarehouseCreated(saved.warehouseId);
      } catch (e) {
        await this.warehouseRepo.remove(saved); // keep local and platform in step
        throw e;
      }
    }
    return saved;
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

    const saved = await this.warehouseRepo.save(warehouse);
    if (this.platform.enabled)
      await this.platform.onWarehouseUpdated(saved.warehouseId, saved.warehouseName);
    return saved;
  }

  async remove(id: number) {
    const warehouse = await this.findOne(id);
    if (this.platform.enabled) await this.platform.beforeWarehouseRemoved(warehouse.warehouseId);

    return this.warehouseRepo.remove(warehouse);
  }
}
