import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { actorId, type AuthUser } from 'src/common/auth/ownership';
import {
  ApproveBomDto,
  BomListQueryDto,
  CreateBomDto,
  ItemQueryDto,
  RejectBomDto,
  UpdateBomDto,
} from './manufacturing.dto';
import { ManufacturingService, RD_ROLE } from './manufacturing.service';

type AuthedRequest = { user?: AuthUser };

function me(req: AuthedRequest): number {
  const id = actorId(req.user);
  if (!id) throw new ForbiddenException('Không xác định được tài khoản');
  return id;
}

/**
 * Trang sản xuất (manufacturing.kidoedu.edu.vn). R&D lập công thức và gửi duyệt; chỉ ADMIN duyệt / trả lại.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RD_ROLE, 'ADMIN')
@Controller('manufacturing')
export class ManufacturingController {
  constructor(private readonly manufacturing: ManufacturingService) {}

  /** Chọn vật tư (kind=material) hoặc thành phẩm (kind=product). */
  @Get('items')
  items(@Query() q: ItemQueryDto) {
    return this.manufacturing.items(q);
  }

  @Get('boms')
  list(@Query() q: BomListQueryDto) {
    return this.manufacturing.list(q);
  }

  @Get('boms/:id')
  get(@Param('id') id: string) {
    return this.manufacturing.get(id);
  }

  @Post('boms')
  create(@Body() dto: CreateBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.create(dto, me(req));
  }

  @Patch('boms/:id')
  update(@Param('id') id: string, @Body() dto: UpdateBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.update(id, dto, me(req));
  }

  @Post('boms/:id/submit')
  submit(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.submit(id, me(req));
  }

  /** Tạo phiên bản nháp mới từ công thức đã duyệt để chỉnh sửa. */
  @Post('boms/:id/revisions')
  revise(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.revise(id, me(req));
  }

  @Roles('ADMIN')
  @Post('boms/:id/approve')
  approve(@Param('id') id: string, @Body() dto: ApproveBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.approve(id, dto, me(req));
  }

  @Roles('ADMIN')
  @Post('boms/:id/reject')
  reject(@Param('id') id: string, @Body() dto: RejectBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.reject(id, dto, me(req));
  }
}
