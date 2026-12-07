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
import { TagsService } from './tags.service';

const actor = (req: any): number | null => {
  const id = Number(req?.user?.user_id);
  return Number.isInteger(id) ? id : null;
};

/**
 * Thư viện tag Highlight. Đọc công khai (gợi ý khi gắn tag); tag mới được tạo khi lưu sản phẩm.
 * Quản lý (đổi tên, ẩn, xoá, gộp, tách) cần product.attribute.manage.
 */
@Controller('tags')
export class TagsController {
  constructor(private readonly service: TagsService) {}

  /** status: 1 (mặc định) | 0 | all */
  @Get()
  list(@Query('q') q?: string, @Query('status') status?: string) {
    return this.service.list(q, status);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  /** body { name } — "A, B" tạo 2 tag. Trả mảng tag đã tạo. */
  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  create(@Body('name') name: unknown, @Req() req) {
    return this.service.create(name, actor(req));
  }

  /** body { name?, status? } */
  @Patch(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; status?: number },
    @Req() req,
  ) {
    return this.service.update(id, body ?? {}, actor(req));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }

  /** body { targetId } — gộp tag :id vào targetId. */
  @Post(':id/merge')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  merge(@Param('id', ParseIntPipe) id: number, @Body('targetId') targetId: unknown) {
    return this.service.merge(id, Number(targetId));
  }

  /** body { names?: string[] } — bỏ trống thì tách tên hiện tại theo dấu phẩy. */
  @Post(':id/split')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.attribute.manage')
  split(@Param('id', ParseIntPipe) id: number, @Body('names') names: unknown, @Req() req) {
    return this.service.split(id, names, actor(req));
  }
}
