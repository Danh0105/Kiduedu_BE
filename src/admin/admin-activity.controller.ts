import {
    Controller,
    Get,
    Query,
    UseGuards,
} from '@nestjs/common';
import { AdminActivityService } from './admin-activity.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('admin/activity-logs')
@UseGuards(JwtAuthGuard)
export class AdminActivityController {
    constructor(
        private readonly activityService: AdminActivityService,
    ) { }

    @Get()
    async getLogs(
        @Query('page') page = 1,
        @Query('limit') limit = 20,
        @Query('adminId') adminId?: number,
        @Query('action') action?: string,
        @Query('module') module?: string,
        @Query('search') search?: string,
        @Query('from') from?: string,
        @Query('to') to?: string,
    ) {
        return this.activityService.getLogs({
            page: +page,
            limit: +limit,
            adminId,
            action,
            module,
            search,
            from,
            to,
        });
    }

}
