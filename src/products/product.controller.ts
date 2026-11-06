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


@Controller('products')
export class ProductController {
  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly productService: ProductService,

  ) { }
  @Get('home-data')
  @UseInterceptors(CacheInterceptor)
  @CacheTTL(60)
  getHome() {
    return this.productService.getHomeDataUltraFast();
  }
  // product.controller.ts
  @Public()
  @Post()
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
    /* ===============================
    1) PARSE VARIANTS
=============================== */
    let variants = [];
    if (body.variants) {
      try {
        variants = JSON.parse(body.variants);
      } catch {
        throw new BadRequestException('variants must be valid JSON');
      }
    }

    /* ===============================
        2) TÁCH FILE
    =============================== */
    const primaryIndex = Number(body.primaryImageIndex ?? 0);

    const productImages = files
      .filter(f => f.fieldname === 'newImages')
      .map((file, index) => ({
        file,
        isPrimary: index === primaryIndex,
      }));

    const variantFiles = files.filter(f =>
      f.fieldname.startsWith('variantImage_'),
    );

    /* ===============================
        3) GỌI SERVICE
    =============================== */
    return this.productService.create(
      {
        ...body,
        variants,
        createdBy: Number(body.createdBy),
      },
      productImages,
      variantFiles,
      req
    );
  }



  @Public()
  @Get()
  async findAll(@Query() query: GetProductsQueryDto) {
    console.log(query);

    const result = await this.productService.findAllPaginated(
      query.page,
      query.limit,
      {
        categoryId: query.category_id,
        min_price: query.min,
        max_price: query.max,
        featured: query.featured === 1,
        discount: query.discount === 1,
        sort: query.sort,
        q: query.q,
      },
    );

    return {
      success: true,
      message: "Products retrieved successfully",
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
  async findAllForAdmin(@Query() query: AdminProductQueryDto) {

    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    const { items, total } =
      await this.productService.findAllPaginatedForAdmin(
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
          stockStatus: query.stock === 'in_stock'
            ? 'in'
            : query.stock === 'out_of_stock'
              ? 'out'
              : undefined,
          sort: query.sort,
        }
      );

    return {
      success: true,
      message: "Products retrieved successfully",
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
  async findAllForAdminInventoryProduct(@Query() query: AdminProductQueryDto) {

    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    const { items, total } =
      await this.productService.findAllForAdminInventoryProduct(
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
          stockStatus: query.stock === 'in_stock'
            ? 'in'
            : query.stock === 'out_of_stock'
              ? 'out'
              : undefined,
          sort: query.sort,
        }
      );

    return {
      success: true,
      message: "Products retrieved successfully",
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
  async findAllForAdminInventoryReceipt(
    @Query('page') page = 1,
    @Query('limit') limit = 20,
    @Query('q') q?: string
  ) {

    const result =
      await this.productService.findAllForAdminInventoryReceipt(
        Number(page),
        Number(limit),
        q
      );

    return {
      success: true,
      message: "Products retrieved successfully",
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
  @Get(':id')
  async findOne(@Param('id') id: number) {
    const product = await this.productService.findOne(id);

    return {
      success: true,
      message: "Product retrieved successfully",
      statusCode: HttpStatus.OK,
      data: product
    };
  }

  @Public()
  @Put(':id')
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
    @UploadedFiles() files: Express.Multer.File[], // ← Nhận mảng tất cả file
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: false,
        forbidUnknownValues: false,
        skipMissingProperties: true,
      }),
    ) body: any,
    @Req() req,
  ) {
    let images = [];
    let variants = [];

    try {
      images = body.images ? JSON.parse(body.images as string) : [];
      variants = body.variants ? JSON.parse(body.variants as string) : [];
    } catch (e) {
      console.log('Parse error:', e);
    }


    return this.productService.update(id, { ...body, images, variants }, files, req);
  }

  @Public()
  @Delete(':id')
  async remove(@Param('id') id: number, @Req() req, @Body('deleteBy') deleteBy: number,
  ) {
    await this.productService.remove(id, req, deleteBy);
    return {
      success: true,
      message: 'Product deleted successfully',
      statusCode: HttpStatus.OK,
      data: null,
    };
  }
  @Post('upload-image')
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
  @Get('home-data')
  @UseInterceptors(CacheInterceptor)
  @CacheTTL(60)
  async getHomeData() {
    return this.productService.buildHomeDataUltraFast();
  }

}
