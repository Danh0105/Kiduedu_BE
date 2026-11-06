import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AdminActivityLog } from "./admin-activity-log.entity";
import { AdminActivityService } from './admin-activity.service';
import { AdminActivityController } from "./admin-activity.controller";

// src/admin-activity/admin-activity.module.ts
@Module({
    imports: [
        TypeOrmModule.forFeature([AdminActivityLog]),
    ],
    controllers: [AdminActivityController],
    providers: [AdminActivityService],
    exports: [AdminActivityService], // ⭐ RẤT QUAN TRỌNG
})
export class AdminActivityModule { }
