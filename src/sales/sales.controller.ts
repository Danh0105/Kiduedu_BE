import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { actorId, type AuthUser } from 'src/common/auth/ownership';
import { AssignSaleDto, CreateSaleCustomerDto, MonthQueryDto, SalePageQueryDto } from './sales.dto';
import { SALE_ROLE, SalesService } from './sales.service';

type AuthedRequest = { user?: AuthUser };

function me(req: AuthedRequest): number {
  const id = actorId(req.user);
  if (!id) throw new ForbiddenException('Không xác định được tài khoản');
  return id;
}

/** Trang sale (sales.kidoedu.edu.vn): chỉ dữ liệu của chính tài khoản sale. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(SALE_ROLE)
@Controller('sales/me')
export class SalesMeController {
  constructor(private readonly sales: SalesService) {}

  @Get('kpi')
  kpi(@Query() q: MonthQueryDto, @Req() req: AuthedRequest) {
    return this.sales.kpi(me(req), q.month);
  }

  @Get('customers')
  customers(@Query() q: SalePageQueryDto, @Req() req: AuthedRequest) {
    return this.sales.customersOf(me(req), q);
  }

  @Post('customers')
  addCustomer(@Body() dto: CreateSaleCustomerDto, @Req() req: AuthedRequest) {
    return this.sales.addCustomer(me(req), dto);
  }

  @Get('orders')
  orders(@Query() q: SalePageQueryDto, @Req() req: AuthedRequest) {
    return this.sales.ordersOf(me(req), q);
  }
}

/** Admin: KPI các sale, gán khách cho sale. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('sales')
export class SalesAdminController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  list(@Query() q: MonthQueryDto) {
    return this.sales.listSales(q.month);
  }

  @Get(':saleId/customers')
  customers(@Param('saleId', ParseIntPipe) saleId: number, @Query() q: SalePageQueryDto) {
    return this.sales.customersOf(saleId, q);
  }

  @Get(':saleId/orders')
  orders(@Param('saleId', ParseIntPipe) saleId: number, @Query() q: SalePageQueryDto) {
    return this.sales.ordersOf(saleId, q);
  }

  @Put('customers/:customerId')
  assign(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Body() dto: AssignSaleDto,
    @Req() req: AuthedRequest,
  ) {
    return this.sales.assign(customerId, dto.saleId ?? null, actorId(req.user));
  }
}
