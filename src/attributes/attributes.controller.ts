import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { AttributesService } from './attributes.service';
import type { AttributeInput, CategoryAttributeInput, OptionInput } from './attributes.service';

/** Quản lý thuộc tính EAV. Đọc công khai (storefront dựng bộ lọc); ghi cần product.attribute.manage. */
@Controller('attributes')
export class AttributesController {
  constructor(private readonly service: AttributesService) {}

  @Get()
  list(@Query('q') q?: string, @Query('status') status?: string) {
    return this.service.list({ q, status: status === undefined ? undefined : Number(status) });
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  create(@Body() body: AttributeInput) {
    return this.service.create(body);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: AttributeInput) {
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
  addOption(@Param('id', ParseIntPipe) id: number, @Body() body: OptionInput) {
    return this.service.addOption(id, body);
  }

  @Patch(':id/options/:optionId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  updateOption(
    @Param('id', ParseIntPipe) id: number,
    @Param('optionId', ParseIntPipe) optionId: number,
    @Body() body: OptionInput,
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

/** Thuộc tính của danh mục: trục biến thể / bắt buộc / lọc / thứ tự / nhóm. */
@Controller('categories/:categoryId/attributes')
export class CategoryAttributesController {
  constructor(private readonly service: AttributesService) {}

  @Get()
  list(@Param('categoryId', ParseIntPipe) categoryId: number) {
    return this.service.categoryAttributes(categoryId);
  }

  /** body { attributes: [{ attributeId|code, isVariantAxis, isRequired, isFilterable, sortOrder, groupName }] } — thay toàn bộ. */
  @Put()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  set(
    @Param('categoryId', ParseIntPipe) categoryId: number,
    @Body('attributes') attributes: CategoryAttributeInput[],
  ) {
    return this.service.setCategoryAttributes(categoryId, attributes);
  }
}
