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
  CreateOrderDto,
  ItemQueryDto,
  MaterialIssueDto,
  OrderListQueryDto,
  OutputDto,
  RejectBomDto,
  UpdateBomDto,
} from './manufacturing.dto';
import { ManufacturingService, RD_ROLE, RD_STAFF_ROLE } from './manufacturing.service';

type AuthedRequest = { user?: AuthUser };

function me(req: AuthedRequest): number {
  const id = actorId(req.user);
  if (!id) throw new ForbiddenException('Không xác định được tài khoản');
  return id;
}

const ADMIN = 'ADMIN';

/**
 * Trang sản xuất (manufacturing.kidoedu.edu.vn).
 * - Trưởng phòng R&D (RD): lập công thức, gửi duyệt; tạo / phát hành / huỷ lệnh sản xuất; làm được việc của nhân viên.
 * - Nhân viên R&D (RD_STAFF): xem; thực hiện lệnh (xuất vật tư, ghi thành phẩm, hoàn thành).
 * - ADMIN: mọi việc, và là người duy nhất duyệt / trả lại công thức.
 * Mặc định (khai ở class) là quyền xem cho cả ba role; thao tác ghi khai riêng từng endpoint.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RD_ROLE, RD_STAFF_ROLE, ADMIN)
@Controller('manufacturing')
export class ManufacturingController {
  constructor(private readonly manufacturing: ManufacturingService) {}

  /** Chọn vật tư (kind=material) hoặc thành phẩm (kind=product). */
  @Get('items')
  items(@Query() q: ItemQueryDto) {
    return this.manufacturing.items(q);
  }

  @Get('warehouses')
  warehouses() {
    return this.manufacturing.warehouses();
  }

  // ---------------- công thức ----------------

  @Get('boms')
  list(@Query() q: BomListQueryDto) {
    return this.manufacturing.list(q);
  }

  @Get('boms/:id')
  get(@Param('id') id: string) {
    return this.manufacturing.get(id);
  }

  @Roles(RD_ROLE, ADMIN)
  @Post('boms')
  create(@Body() dto: CreateBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.create(dto, me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Patch('boms/:id')
  update(@Param('id') id: string, @Body() dto: UpdateBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.update(id, dto, me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Post('boms/:id/submit')
  submit(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.submit(id, me(req));
  }

  /** Tạo phiên bản nháp mới từ công thức đã duyệt để chỉnh sửa. */
  @Roles(RD_ROLE, ADMIN)
  @Post('boms/:id/revisions')
  revise(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.revise(id, me(req));
  }

  @Roles(ADMIN)
  @Post('boms/:id/approve')
  approve(@Param('id') id: string, @Body() dto: ApproveBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.approve(id, dto, me(req));
  }

  @Roles(ADMIN)
  @Post('boms/:id/reject')
  reject(@Param('id') id: string, @Body() dto: RejectBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.reject(id, dto, me(req));
  }

  // ---------------- lệnh sản xuất ----------------

  @Get('orders')
  orders(@Query() q: OrderListQueryDto) {
    return this.manufacturing.orders(q);
  }

  @Get('orders/:id')
  order(@Param('id') id: string) {
    return this.manufacturing.order(id);
  }

  @Get('orders/:id/availability')
  availability(@Param('id') id: string) {
    return this.manufacturing.availability(id);
  }

  @Roles(RD_ROLE, ADMIN)
  @Post('orders')
  createOrder(@Body() dto: CreateOrderDto, @Req() req: AuthedRequest) {
    return this.manufacturing.createOrder(dto, me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Post('orders/:id/release')
  release(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.orderAction(id, 'release', me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.orderAction(id, 'cancel', me(req));
  }

  @Post('orders/:id/material-issues')
  issue(@Param('id') id: string, @Body() dto: MaterialIssueDto, @Req() req: AuthedRequest) {
    return this.manufacturing.issueMaterials(id, dto, me(req));
  }

  @Post('orders/:id/outputs')
  output(@Param('id') id: string, @Body() dto: OutputDto, @Req() req: AuthedRequest) {
    return this.manufacturing.recordOutput(id, dto, me(req));
  }

  @Post('orders/:id/complete')
  complete(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.orderAction(id, 'complete', me(req));
  }
}
