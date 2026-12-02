import {
  Body,
  Controller,
  Delete,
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
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { CustomerAddressService } from './customer-address.service';
import type { CustomerAddress } from './entities/customer-address.entity';
import { CreateCustomerAddressDto, UpdateCustomerAddressDto } from './dto/customer-address.dto';

type CustomerRequest = { user: { sub?: number; user_id: number } };

@Controller('me/addresses')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class CustomerAddressController {
  constructor(private readonly addresses: CustomerAddressService) {}

  @Get()
  async list(@Req() req: CustomerRequest) {
    return (await this.addresses.list(req.user.sub ?? req.user.user_id)).map(toResponse);
  }

  @Post()
  async create(@Req() req: CustomerRequest, @Body() body: CreateCustomerAddressDto) {
    return toResponse(await this.addresses.create(req.user.sub ?? req.user.user_id, body));
  }

  @Patch(':id')
  async update(
    @Req() req: CustomerRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateCustomerAddressDto,
  ) {
    return toResponse(await this.addresses.update(req.user.sub ?? req.user.user_id, id, body));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) {
    await this.addresses.remove(req.user.sub ?? req.user.user_id, id);
  }

  @Patch(':id/default')
  async setDefault(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) {
    return toResponse(await this.addresses.setDefault(req.user.sub ?? req.user.user_id, id));
  }
}

function toResponse({
  id,
  label,
  fullName,
  phoneNumber,
  street,
  ward,
  district,
  city,
  isDefault,
  createdAt,
  updatedAt,
}: CustomerAddress) {
  return {
    id,
    label,
    fullName,
    phoneNumber,
    street,
    ward,
    district,
    city,
    isDefault,
    createdAt,
    updatedAt,
  };
}
