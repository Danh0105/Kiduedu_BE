import { Module } from '@nestjs/common';
import { InventoryPlatformModule } from 'src/inventory-platform/inventory-platform.module';
import { ManufacturingClient } from './manufacturing.client';
import { ManufacturingController } from './manufacturing.controller';
import { ManufacturingService } from './manufacturing.service';

/** Cầu nối tới manufacturing-services cho trang manufacturing.kidoedu.edu.vn (role RD + ADMIN). */
@Module({
  imports: [InventoryPlatformModule],
  controllers: [ManufacturingController],
  providers: [ManufacturingClient, ManufacturingService],
})
export class ManufacturingModule {}
