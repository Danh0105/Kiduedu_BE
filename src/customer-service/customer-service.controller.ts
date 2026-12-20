import { Controller, Get, Post, Body, Param, Delete, Put, ParseUUIDPipe } from '@nestjs/common';
import { CustomerServiceService } from './customer-service.service';
import { CustomerServiceEntity } from './customer-service.entity';
import { CreateCustomerServiceDto } from './dto/create-customer-service.dto';
import { UpdateCustomerServiceDto } from './dto/update-customer-service.dto';

@Controller('customer-services')
export class CustomerServiceController {
  constructor(private readonly csService: CustomerServiceService) {}

  @Get()
  getAll(): Promise<CustomerServiceEntity[]> {
    return this.csService.findAll();
  }

  @Get(':id')
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.csService.findOne(id);
  }

  @Post()
  create(@Body() data: CreateCustomerServiceDto) {
    return this.csService.create(data);
  }

  @Put(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() data: UpdateCustomerServiceDto) {
    return this.csService.update(id, data);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.csService.remove(id);
  }
}
