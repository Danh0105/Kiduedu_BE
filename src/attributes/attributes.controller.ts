import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { AttributesService } from './attributes.service';
import {
  AttributeInputDto,
  ListAttributesQueryDto,
  OptionInputDto,
} from './dto/attribute-input.dto';

/** Quản lý thuộc tính EAV. Đọc công khai; ghi cần product.attribute.manage. */
@Controller('attributes')
export class AttributesController {
  constructor(private readonly service: AttributesService) {}

  @Get()
  list(@Query() query: ListAttributesQueryDto) {
    return this.service.list({ q: query.q, status: query.status });
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  create(@Body() body: AttributeInputDto) {
    return this.service.create(body);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: AttributeInputDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }

  @Post(':id/options')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  addOption(@Param('id', ParseIntPipe) id: number, @Body() body: OptionInputDto) {
    return this.service.addOption(id, body);
  }

  @Patch(':id/options/:optionId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  updateOption(
    @Param('id', ParseIntPipe) id: number,
    @Param('optionId', ParseIntPipe) optionId: number,
    @Body() body: OptionInputDto,
  ) {
    return this.service.updateOption(id, optionId, body);
  }

  @Delete(':id/options/:optionId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  removeOption(
    @Param('id', ParseIntPipe) id: number,
    @Param('optionId', ParseIntPipe) optionId: number,
  ) {
    return this.service.removeOption(id, optionId);
  }
}
