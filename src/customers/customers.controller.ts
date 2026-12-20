import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { Public } from 'src/auth/public.decorator';
import { PhoneAuthRateLimiter } from 'src/auth/phone-auth-rate-limiter';
import { CustomerLookupDto } from './dto/customer-lookup.dto';
import { CustomersQueryDto } from './dto/customers-query.dto';
import { CustomersService } from './customers.service';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @Permissions('user.read')
  list(@Query() query: CustomersQueryDto) {
    return this.customers.list(query);
  }

  @Get(':id')
  @Permissions('user.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.customers.findOne(id);
  }
}

/** Tra cứu công khai cho checkout không đăng nhập ("Có phải bạn là …?"). */
@Controller('customers')
export class CustomerLookupController {
  private readonly limiter = new PhoneAuthRateLimiter();

  constructor(private readonly customers: CustomersService) {}

  @Public()
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  lookup(@Body() body: CustomerLookupDto, @Req() req: Request) {
    const phone = this.customers.requirePhone(body.phone);
    this.limiter.consume(req.ip ?? req.socket?.remoteAddress ?? '', phone);
    return this.customers.lookup(phone);
  }
}
