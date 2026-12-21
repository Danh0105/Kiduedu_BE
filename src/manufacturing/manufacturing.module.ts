import { Module } from '@nestjs/common';
import { InventoryPlatformModule } from 'src/inventory-platform/inventory-platform.module';
import { UploadService } from 'src/upload/upload.service';
import { ManufacturingClient } from './manufacturing.client';
import { ManufacturingController } from './manufacturing.controller';
import { ManufacturingRequestsService } from './manufacturing-requests.service';
import { ManufacturingService } from './manufacturing.service';
import { MaterialProposalsService } from './material-proposals.service';

/** Cầu nối tới manufacturing-services cho trang manufacturing.kidoedu.edu.vn (role RD + ADMIN). */
@Module({
  imports: [InventoryPlatformModule],
  controllers: [ManufacturingController],
  providers: [
    ManufacturingClient,
    ManufacturingService,
    ManufacturingRequestsService,
    MaterialProposalsService,
    UploadService,
  ],
})
export class ManufacturingModule {}
