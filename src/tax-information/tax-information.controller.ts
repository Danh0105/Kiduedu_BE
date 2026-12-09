import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PhoneAuthRateLimiter } from 'src/auth/phone-auth-rate-limiter';
import { Public } from 'src/auth/public.decorator';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { actorId, type AuthUser } from 'src/common/auth/ownership';
import { CreateTaxInformationDto, UpdateTaxInformationDto } from './dto/tax-information.dto';
import type { TaxInformation } from './entities/tax-information.entity';
import { TaxInformationService } from './tax-information.service';
import { TaxLookupService } from './tax-lookup.service';

type AuthedRequest = { user?: AuthUser & { sub?: number } };

function me(req: AuthedRequest): number {
  const id = actorId({ user_id: req.user?.sub ?? req.user?.user_id });
  if (!id) throw new ForbiddenException('Không xác định được tài khoản');
  return id;
}

export function toTaxInformationResponse(t: TaxInformation) {
  return {
    id: t.id,
    customerId: t.customerId,
    buyerType: t.buyerType,
    name: t.name,
    taxCode: t.taxCode,
    address: t.address,
    email: t.email,
    buyerName: t.buyerName,
    isDefault: t.isDefault,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/** Khách đăng nhập: thông tin xuất hoá đơn của chính mình. */
@Controller('me/tax-information')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class MyTaxInformationController {
  constructor(private readonly tax: TaxInformationService) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    return (await this.tax.list(await this.tax.customerIdOfUser(me(req)))).map(
      toTaxInformationResponse,
    );
  }

  @Post()
  async create(@Req() req: AuthedRequest, @Body() dto: CreateTaxInformationDto) {
    const userId = me(req);
    return toTaxInformationResponse(
      await this.tax.create(await this.tax.customerIdOfUser(userId), dto, userId),
    );
  }

  @Patch(':id')
  async update(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaxInformationDto,
  ) {
    const userId = me(req);
    return toTaxInformationResponse(
      await this.tax.update(await this.tax.customerIdOfUser(userId), id, dto, userId),
    );
  }

  @Patch(':id/default')
  async setDefault(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    const userId = me(req);
    return toTaxInformationResponse(
      await this.tax.setDefault(await this.tax.customerIdOfUser(userId), id, userId),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    const userId = me(req);
    await this.tax.remove(await this.tax.customerIdOfUser(userId), id, userId);
  }
}

/** Admin: thông tin xuất hoá đơn của một khách. */
@Controller('customers/:customerId/tax-information')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminTaxInformationController {
  constructor(private readonly tax: TaxInformationService) {}

  @Get()
  async list(@Param('customerId', ParseIntPipe) customerId: number) {
    return (await this.tax.list(customerId)).map(toTaxInformationResponse);
  }

  @Post()
  async create(
    @Req() req: AuthedRequest,
    @Param('customerId', ParseIntPipe) customerId: number,
    @Body() dto: CreateTaxInformationDto,
  ) {
    return toTaxInformationResponse(await this.tax.create(customerId, dto, me(req)));
  }

  @Patch(':id')
  async update(
    @Req() req: AuthedRequest,
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaxInformationDto,
  ) {
    return toTaxInformationResponse(await this.tax.update(customerId, id, dto, me(req)));
  }

  @Patch(':id/default')
  async setDefault(
    @Req() req: AuthedRequest,
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return toTaxInformationResponse(await this.tax.setDefault(customerId, id, me(req)));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Req() req: AuthedRequest,
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.tax.remove(customerId, id, me(req));
  }
}

/** Sale: thông tin xuất hoá đơn của khách mình giới thiệu. */
@Controller('sales/me/customers/:customerId/tax-information')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SALE')
export class SaleTaxInformationController {
  constructor(private readonly tax: TaxInformationService) {}

  @Get()
  async list(@Req() req: AuthedRequest, @Param('customerId', ParseIntPipe) customerId: number) {
    await this.tax.assertSaleOwnsCustomer(me(req), customerId);
    return (await this.tax.list(customerId)).map(toTaxInformationResponse);
  }

  @Post()
  async create(
    @Req() req: AuthedRequest,
    @Param('customerId', ParseIntPipe) customerId: number,
    @Body() dto: CreateTaxInformationDto,
  ) {
    const saleId = me(req);
    await this.tax.assertSaleOwnsCustomer(saleId, customerId);
    return toTaxInformationResponse(await this.tax.create(customerId, dto, saleId));
  }

  @Patch(':id')
  async update(
    @Req() req: AuthedRequest,
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaxInformationDto,
  ) {
    const saleId = me(req);
    await this.tax.assertSaleOwnsCustomer(saleId, customerId);
    return toTaxInformationResponse(await this.tax.update(customerId, id, dto, saleId));
  }
}

/** Gợi ý tên / địa chỉ theo MST (công khai, giới hạn tần suất theo IP). */
@Controller('tax-lookup')
export class TaxLookupController {
  private readonly limiter = new PhoneAuthRateLimiter();

  constructor(private readonly lookup: TaxLookupService) {}

  @Public()
  @Get(':taxCode')
  find(@Param('taxCode') taxCode: string, @Req() req: Request) {
    this.limiter.consume(req.ip ?? req.socket?.remoteAddress ?? '', 'tax-lookup');
    return this.lookup.lookup(taxCode);
  }
}
