import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Put,
  Delete,
  HttpStatus,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  UploadedFile,
  ParseIntPipe,
  BadRequestException,
  ValidationPipe,
  Req,
  NotFoundException,
} from '@nestjs/common';

import { Public } from 'src/auth/public.decorator';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { productImageStorage } from 'src/multer.config';

import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { CacheInterceptor, CacheTTL } from '@nestjs/cache-manager';
import { Product } from './entities/product.entity';
import { ProductService } from './product.service';
import { GetProductsQueryDto } from './dto/get-product-query.dto';
import { AdminProductQueryDto } from './dto/admin-product-query.dto';
import { actorId, isStoreOwner } from 'src/common/auth/ownership';

@Controller('products')
export class ProductController {
  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly productService: ProductService,
  ) {}
  @Get('home-data')
  @UseInterceptors(CacheInterceptor)
  @CacheTTL(60_000)
  getHome() {
    return this.productService.getHomeDataUltraFast();
  }
  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.create')
  @UseInterceptors(
    AnyFilesInterceptor({
      storage: productImageStorage, // ✅ QUAN TRỌNG NHẤT
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: (req, file, cb) => {
        const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (allowed.includes(file.mimetype)) cb(null, true);
        else cb(new BadRequestException('Chỉ chấp nhận ảnh'), false);
      },
    }),
  )
  async create(
    @UploadedFiles() files: Express.Multer.File[],
    @Body(new ValidationPipe({ transform: true })) body: any,
    @Req() req,
  ) {
    files ??= [];
    /* ===============================
    1) PARSE VARIANTS
=============================== */
    let variants = [];
    if (body.variants) {
      try {
        variants = typeof body.variants === 'string' ? JSON.parse(body.variants) : body.variants;
      } catch {
        throw new BadRequestException('variants must be valid JSON');
      }
    }

    /* ===============================
        2) TÁCH FILE
    =============================== */
    const primaryIndex = Number(body.primaryImageIndex ?? 0);

    const productImages = files
      .filter((f) => f.fieldname === 'newImages')
      .map((file, index) => ({
        file,
        isPrimary: index === primaryIndex,
      }));

    /* ===============================
        3) GỌI SERVICE
    =============================== */
    return this.productService.create(
      {
        ...body,
        variants,
      },
      productImages,
      req,
    );
  }

  @Public()
  @Get()
  async findAll(@Query() query: GetProductsQueryDto) {
    const result = await this.productService.findAllPaginated(query.page, query.limit, {
      categoryId: query.category_id,
      min_price: query.min,
      max_price: query.max,
      featured: query.featured === 1,
      discount: query.discount === 1,
      sort: query.sort,
      q: query.q,
      attr: query.attr,
    });

    return {
      success: true,
      message: 'Products retrieved successfully',
      statusCode: HttpStatus.OK,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        last_page: result.totalPages,
      },
      data: result.items,
    };
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.read')
  async findAllForAdmin(@Query() query: AdminProductQueryDto, @Req() req) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    const { items, total } = await this.productService.findAllPaginatedForAdmin(page, limit, {
      categoryId: query.category_id,
      q: query.q,
      status: query.status,
      minPrice: query.min_price,
      maxPrice: query.max_price,
      // Chủ cửa hàng chỉ xem sản phẩm của mình.
      createdBy: isStoreOwner(req.user) ? (actorId(req.user) ?? -1) : query.created_by,
      fromDate: query.from_date,
      toDate: query.to_date,
      stockStatus:
        query.stock === 'in_stock' ? 'in' : query.stock === 'out_of_stock' ? 'out' : undefined,
      sort: query.sort,
    });

    return {
      success: true,
      message: 'Products retrieved successfully',
      statusCode: HttpStatus.OK,
      meta: {
        total,
        page,
        limit,
        last_page: Math.ceil(total / limit),
      },
      data: items,
    };
  }

  @Get('admin-inventory-products')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.read')
  async findAllForAdminInventoryProduct(@Query() query: AdminProductQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    const { items, total } = await this.productService.findAllForAdminInventoryProduct(
      page,
      limit,
      {
        categoryId: query.category_id,
        q: query.q,
        status: query.status,
        minPrice: query.min_price,
        maxPrice: query.max_price,
        createdBy: query.created_by,
        fromDate: query.from_date,
        toDate: query.to_date,
        stockStatus:
          query.stock === 'in_stock' ? 'in' : query.stock === 'out_of_stock' ? 'out' : undefined,
        sort: query.sort,
      },
    );

    return {
      success: true,
      message: 'Products retrieved successfully',
      statusCode: HttpStatus.OK,
      meta: {
        total,
        page,
        limit,
        last_page: Math.ceil(total / limit),
      },
      data: items,
    };
  }

  @Get('admin-inventory-receipt')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.read')
  async findAllForAdminInventoryReceipt(
    @Query('page') page = 1,
    @Query('limit') limit = 20,
    @Query('q') q?: string,
  ) {
    const result = await this.productService.findAllForAdminInventoryReceipt(
      Number(page),
      Number(limit),
      q,
    );

    return {
      success: true,
      message: 'Products retrieved successfully',
      statusCode: HttpStatus.OK,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        last_page: result.pages,
      },
      data: result.items,
    };
  }
  @Public()
  /** Ô tìm SKU một bước cho nhập/xuất/chuyển kho, kiểm kho: ?q=iphone đỏ → danh sách product_detail. */
  @Get('admin-inventory-skus')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.read')
  async searchInventorySkus(@Query('q') q = '', @Query('limit') limit = 30, @Req() req) {
    const data = await this.productService.searchSkus(
      q,
      Number(limit),
      isStoreOwner(req.user) ? (actorId(req.user) ?? -1) : undefined,
    );
    return { success: true, statusCode: HttpStatus.OK, data };
  }

  @Get(':id')
  async findOne(@Param('id') id: number) {
    const product = await this.productService.findOne(id);

    return {
      success: true,
      message: 'Product retrieved successfully',
      statusCode: HttpStatus.OK,
      data: product,
    };
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  @UseInterceptors(
    AnyFilesInterceptor({
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
      fileFilter: (req, file, cb) => {
        const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (allowed.includes(file.mimetype)) cb(null, true);
        else cb(new BadRequestException('Chỉ chấp nhận ảnh'), false);
      },
    }),
  )
  async update(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFiles() files: Express.Multer.File[] = [], // ← Nhận mảng tất cả file
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: false,
        forbidUnknownValues: false,
        skipMissingProperties: true,
      }),
    )
    body: any,
    @Req() req,
  ) {
    const update = { ...body };

    try {
      for (const field of ['images', 'imageManifest', 'variants']) {
        if (typeof body[field] === 'string') update[field] = JSON.parse(body[field]);
      }
    } catch {
      throw new BadRequestException('Image metadata and variants must be valid JSON');
    }

    return this.productService.update(id, update, files, req);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.delete')
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req) {
    const result = await this.productService.remove(id, req);
    return {
      success: true,
      message:
        result.mode === 'hard'
          ? 'Product deleted successfully'
          : 'Sản phẩm đã phát sinh đơn/kho nên được ẩn thay vì xoá',
      statusCode: HttpStatus.OK,
      data: result,
    };
  }
  @Post('upload-image')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  @UseInterceptors(
    AnyFilesInterceptor({
      storage: diskStorage({
        destination: './temp-uploads',
        filename: (req, file, callback) => {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
          const ext = extname(file.originalname);
          callback(null, `tmp-${uniqueSuffix}${ext}`);
        },
      }),
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
      fileFilter: (req, file, callback) => {
        // Chỉ cho phép ảnh
        if (!file.originalname.match(/\.(jpg|jpeg|png|webp|gif)$/i)) {
          return callback(new Error('Chỉ chấp nhận file ảnh!'), false);
        }
        // Cho phép: newImages và mọi field bắt đầu bằng variantImage_
        if (file.fieldname === 'newImages' || file.fieldname.startsWith('variantImage_')) {
          return callback(null, true);
        }
        // Chặn các field lạ
        return callback(new Error('Field không hợp lệ!'), false);
      },
    }),
  )
  uploadFile(@UploadedFile() file: Express.Multer.File) {
    return {
      imageUrl: `/uploads/products/${file.filename}`, // lưu trong DB
    };
  }
  @Public()
  @Get('slug/:slug')
  async findBySlug(@Param('slug') slug: string) {
    const product = await this.productService.findBySlug(slug);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return {
      success: true,
      message: 'Product retrieved successfully',
      statusCode: HttpStatus.OK,
      data: product,
    };
  }
}
