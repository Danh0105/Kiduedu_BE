import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { actorId, type AuthUser } from 'src/common/auth/ownership';
import { UploadService } from 'src/upload/upload.service';
import {
  ApproveBomDto,
  BomListQueryDto,
  CancelRequestDto,
  CreateBomDto,
  CreateMaterialProposalDto,
  CreateOrderDto,
  CreateRequestDto,
  FinishOrderDto,
  ItemQueryDto,
  OrderListQueryDto,
  ProposalListQueryDto,
  RejectBomDto,
  RequestCreateOrderDto,
  RequestListQueryDto,
  ReviewProposalDto,
  UpdateBomDto,
} from './manufacturing.dto';
import { ManufacturingRequestsService } from './manufacturing-requests.service';
import { ManufacturingService, RD_ROLE, RD_STAFF_ROLE } from './manufacturing.service';
import { MaterialProposalsService } from './material-proposals.service';

type AuthedRequest = { user?: AuthUser };

function me(req: AuthedRequest): number {
  const id = actorId(req.user);
  if (!id) throw new ForbiddenException('Không xác định được tài khoản');
  return id;
}

const ADMIN = 'ADMIN';

function isStaff(req: AuthedRequest): boolean {
  const role = req.user?.role;
  return (
    String((typeof role === 'string' ? role : role?.name) ?? '').toUpperCase() === RD_STAFF_ROLE
  );
}

/**
 * Trang sản xuất (manufacturing.kidoedu.edu.vn).
 * - Trưởng phòng R&D (RD): lập công thức, gửi duyệt, đề xuất vật tư mới; nhận yêu cầu lập công thức; làm được việc của nhân viên.
 * - Nhân viên R&D (RD_STAFF): xem; thực hiện lệnh (bắt đầu sản xuất, hoàn thành).
 * - ADMIN: mọi việc; người duy nhất tạo / triển khai / huỷ lệnh, duyệt công thức (chỉnh % hao hụt) và duyệt vật tư đề xuất.
 * Mặc định (khai ở class) là quyền xem cho cả ba role; thao tác ghi khai riêng từng endpoint.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RD_ROLE, RD_STAFF_ROLE, ADMIN)
@Controller('manufacturing')
export class ManufacturingController {
  constructor(
    private readonly manufacturing: ManufacturingService,
    private readonly requests: ManufacturingRequestsService,
    private readonly proposals: MaterialProposalsService,
    private readonly uploads: UploadService,
  ) {}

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
  async create(@Body() dto: CreateBomDto, @Req() req: AuthedRequest) {
    if (dto.requestId) await this.requests.assertForBom(dto.requestId, dto.outputVariantId);
    const bom = await this.manufacturing.create(dto, me(req));
    if (dto.requestId) await this.requests.linkBom(dto.requestId, bom.id);
    return bom;
  }

  @Roles(RD_ROLE, ADMIN)
  @Patch('boms/:id')
  update(@Param('id') id: string, @Body() dto: UpdateBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.update(id, dto, me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Post('boms/:id/submit')
  async submit(@Param('id') id: string, @Req() req: AuthedRequest) {
    // Vật tư đề xuất trong công thức phải được ADMIN duyệt trước.
    const bom = await this.manufacturing.get(id);
    await this.proposals.assertApproved(
      (bom.lines ?? []).map((l) => l.item?.variantId).filter((v): v is number => v !== undefined),
    );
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
    return this.requests.approveBom(id, dto, me(req));
  }

  @Roles(ADMIN)
  @Post('boms/:id/reject')
  reject(@Param('id') id: string, @Body() dto: RejectBomDto, @Req() req: AuthedRequest) {
    return this.manufacturing.reject(id, dto, me(req));
  }

  // ---------------- lệnh sản xuất ----------------

  /** Nhân viên R&D chỉ thấy lệnh đã được ADMIN triển khai (không thấy DRAFT). */
  @Get('orders')
  async orders(@Query() q: OrderListQueryDto, @Req() req: AuthedRequest) {
    if (!isStaff(req)) return this.manufacturing.orders(q);
    if (q.status === 'DRAFT') return { data: [], page: null };
    const page = await this.manufacturing.orders(q);
    return { ...page, data: page.data.filter((o) => o.status !== 'DRAFT') };
  }

  @Get('orders/:id')
  async order(@Param('id') id: string, @Req() req: AuthedRequest) {
    const order = await this.manufacturing.order(id);
    if (isStaff(req) && order.status === 'DRAFT')
      throw new NotFoundException('Không tìm thấy lệnh sản xuất');
    return order;
  }

  @Get('orders/:id/availability')
  availability(@Param('id') id: string) {
    return this.manufacturing.availability(id);
  }

  @Roles(ADMIN)
  @Post('orders')
  createOrder(@Body() dto: CreateOrderDto, @Req() req: AuthedRequest) {
    return this.manufacturing.createOrder(dto, me(req));
  }

  /** Triển khai lệnh xuống nhân viên. */
  @Roles(ADMIN)
  @Post('orders/:id/release')
  release(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.orderAction(id, 'release', me(req));
  }

  @Roles(ADMIN)
  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.orderAction(id, 'cancel', me(req));
  }

  /** Bắt đầu sản xuất: tự tạo phiếu xuất toàn bộ vật tư. */
  @Post('orders/:id/start')
  start(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.manufacturing.start(id, me(req));
  }

  /** Hoàn thành: tự tạo phiếu nhập thành phẩm thực tế rồi đóng lệnh. */
  @Post('orders/:id/finish')
  finish(@Param('id') id: string, @Body() dto: FinishOrderDto, @Req() req: AuthedRequest) {
    return this.manufacturing.finish(id, dto, me(req));
  }

  // ---------------- yêu cầu lập công thức (lệnh cho sản phẩm chưa có công thức) ----------------

  @Roles(ADMIN)
  @Post('requests')
  createRequest(@Body() dto: CreateRequestDto, @Req() req: AuthedRequest) {
    return this.requests.create(dto, me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Get('requests')
  listRequests(@Query() q: RequestListQueryDto) {
    return this.requests.list(q);
  }

  /** Số yêu cầu đang chờ công thức (số đếm trên menu). */
  @Roles(RD_ROLE, ADMIN)
  @Get('requests/summary')
  requestSummary() {
    return this.requests.summary();
  }

  @Roles(RD_ROLE, ADMIN)
  @Get('requests/:id')
  getRequest(@Param('id', ParseIntPipe) id: number) {
    return this.requests.get(id);
  }

  @Roles(ADMIN)
  @Post('requests/:id/cancel')
  cancelRequest(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CancelRequestDto,
    @Req() req: AuthedRequest,
  ) {
    return this.requests.cancel(id, dto.reason, me(req));
  }

  /** Thử lại tạo lệnh khi công thức đã duyệt mà lần tạo tự động bị lỗi. */
  @Roles(ADMIN)
  @Post('requests/:id/create-order')
  requestCreateOrder(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RequestCreateOrderDto,
    @Req() req: AuthedRequest,
  ) {
    return this.requests.createOrder(id, dto, me(req));
  }

  // ---------------- đề xuất vật tư ----------------

  @Roles(RD_ROLE, ADMIN)
  @Get('material-proposals')
  listProposals(@Query() q: ProposalListQueryDto, @Req() req: AuthedRequest) {
    return this.proposals.list(q, me(req));
  }

  @Roles(RD_ROLE, ADMIN)
  @Get('material-proposals/:id')
  getProposal(@Param('id', ParseIntPipe) id: number) {
    return this.proposals.get(id);
  }

  /** multipart/form-data; ảnh (tuỳ chọn) ở field "image", tối đa 5MB. */
  @Roles(RD_ROLE, ADMIN)
  @Post('material-proposals')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req, file, cb) =>
        file.mimetype.startsWith('image/')
          ? cb(null, true)
          : cb(new BadRequestException('Chỉ nhận file ảnh'), false),
    }),
  )
  async createProposal(
    @Body() dto: CreateMaterialProposalDto,
    @Req() req: AuthedRequest,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    const url = image ? await this.uploads.uploadFile(image) : null;
    return this.proposals.create(dto, url, me(req));
  }

  @Roles(ADMIN)
  @Post('material-proposals/:id/approve')
  approveProposal(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewProposalDto,
    @Req() req: AuthedRequest,
  ) {
    return this.proposals.approve(id, dto, me(req));
  }

  @Roles(ADMIN)
  @Post('material-proposals/:id/reject')
  rejectProposal(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectBomDto,
    @Req() req: AuthedRequest,
  ) {
    return this.proposals.reject(id, dto.note, me(req));
  }
}
