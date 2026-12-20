import { Controller, Get, Query } from '@nestjs/common';
import { StatisticsService } from './statistics.service';
import { Public } from 'src/auth/public.decorator';
import { RevenueByMonthQueryDto, TopStatisticsQueryDto } from './dto/statistics-query.dto';

@Controller('statistics')
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}
  @Public()
  @Get('revenue-by-month')
  async revenueByMonth(@Query() query: RevenueByMonthQueryDto) {
    return this.statisticsService.revenueByMonth(query.year || new Date().getFullYear());
  }

  @Get('top-products')
  async topProducts(@Query() query: TopStatisticsQueryDto) {
    return this.statisticsService.topProducts(query.limit || 5);
  }

  @Get('top-customers')
  async topCustomers(@Query() query: TopStatisticsQueryDto) {
    return this.statisticsService.topCustomers(query.limit || 5);
  }

  @Get('order-status')
  async orderStatus() {
    return this.statisticsService.orderStatusCount();
  }
}
