import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { AuthUser } from 'src/common/auth/ownership';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { SupplierService } from './supplier.service';

/**
 * Cần một trong các quyền. Quyền kho cũ (inventory.read/create) vẫn được nhận để token admin/staff
 * cấp trước khi có supplier.* không bị chặn khi lập phiếu nhập.
 */
export function requireAny(user: AuthUser | undefined, perms: string[]) {
  const has = Array.isArray(user?.permissions) ? user.permissions : [];
  if (!perms.some((p) => has.includes(p))) throw new ForbiddenException('Thiếu quyền thao tác');
}

@UseGuards(JwtAuthGuard)
@Controller('suppliers')
export class SupplierController {
  constructor(private readonly supplierService: SupplierService) {}

  @Post()
  create(@Body() dto: CreateSupplierDto, @Req() req: { user?: AuthUser }) {
    requireAny(req.user, ['supplier.create', 'inventory.create']);
    return this.supplierService.create(dto, req.user);
  }

  @Get()
  findAll(
    @Query()
    query: { keyword?: string; q?: string; page?: string; limit?: string; createdBy?: string },
    @Req() req: { user?: AuthUser },
  ) {
    requireAny(req.user, ['supplier.read', 'inventory.read']);
    return this.supplierService.findAll(
      {
        keyword: query.keyword ?? query.q,
        page: Number(query.page) || 1,
        limit: Number(query.limit) || undefined,
        createdBy: query.createdBy,
      },
      req.user,
    );
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user?: AuthUser }) {
    requireAny(req.user, ['supplier.read', 'inventory.read']);
    return this.supplierService.findOne(id, req.user);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
    @Req() req: { user?: AuthUser },
  ) {
    requireAny(req.user, ['supplier.update', 'inventory.create']);
    return this.supplierService.update(id, dto, req.user);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user?: AuthUser }) {
    requireAny(req.user, ['supplier.delete']);
    return this.supplierService.remove(id, req.user);
  }
}
