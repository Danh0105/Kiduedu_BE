import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { CustomersQueryDto } from './customers-query.dto';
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
