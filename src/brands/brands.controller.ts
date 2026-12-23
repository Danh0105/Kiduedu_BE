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
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import type { AuthRequest } from 'src/common/auth/auth-request';
import { actorId } from 'src/common/auth/ownership';
import { BrandsService } from './brands.service';
import { CreateBrandDto, ListBrandsQueryDto, UpdateBrandDto } from './dto/brand.dto';

/** Thương hiệu. Đọc công khai (bộ lọc cửa hàng); ghi cần product.attribute.manage như tag. */
@Controller('brands')
export class BrandsController {
  constructor(private readonly service: BrandsService) {}

  @Get()
  list(@Query() query: ListBrandsQueryDto) {
    return this.service.list(query);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  create(@Body() body: CreateBrandDto, @Req() req: AuthRequest) {
    return this.service.create(body.name, actorId(req.user));
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateBrandDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.update(id, body, actorId(req.user));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
