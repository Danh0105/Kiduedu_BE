import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminActivityService } from './admin-activity.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ActivityLogQueryDto } from './dto/activity-log-query.dto';

@Controller('admin/activity-logs')
@UseGuards(JwtAuthGuard)
export class AdminActivityController {
  constructor(private readonly activityService: AdminActivityService) {}

  @Get()
  async getLogs(@Query() query: ActivityLogQueryDto) {
    return this.activityService.getLogs({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      adminId: query.adminId,
      action: query.action,
      module: query.module,
      search: query.search,
      from: query.from,
      to: query.to,
    });
  }
}
