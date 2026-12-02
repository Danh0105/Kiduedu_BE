import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { FinanceRangeDto, FinanceVouchersQueryDto } from './dto/finance-query.dto';
import { FinanceService } from './finance.service';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Permissions('report.read')
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  /** Tổng thu, tổng chi, chênh lệch trong khoảng ngày. */
  @Get('summary')
  summary(@Query() query: FinanceRangeDto) {
    return this.finance.summary(query);
  }

  /** Danh sách phiếu thu (từ đơn đã thu tiền) và phiếu chi (từ phiếu nhập mua hàng). */
  @Get('money-vouchers')
  vouchers(@Query() query: FinanceVouchersQueryDto) {
    return this.finance.vouchers(query);
  }
}
