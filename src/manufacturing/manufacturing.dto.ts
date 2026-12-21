import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Số thập phân dương dạng chuỗi, tối đa 6 chữ số lẻ (khớp numeric(20,6) của manufacturing-services). */
const DECIMAL = /^(?!0+(\.0+)?$)\d{1,14}(\.\d{1,6})?$/;

export class ItemQueryDto {
  /** material = chỉ vật tư (danh mục "Vật tư" và danh mục con); product = mọi sản phẩm (chọn thành phẩm). */
  @IsIn(['material', 'product'])
  kind: 'material' | 'product' = 'product';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class BomListQueryDto {
  @IsOptional()
  @IsIn(['DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class BomLineDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @Matches(DECIMAL, { message: 'quantity phải là số dương, tối đa 6 chữ số thập phân' })
  quantity: string;

  /** % hao hụt, 0 ≤ x < 100. */
  @IsOptional()
  @Matches(/^\d{1,2}(\.\d{1,6})?$/, { message: 'scrapPercent phải từ 0 đến dưới 100' })
  scrapPercent?: string;
}

export class CreateBomDto {
  /** Mã công thức; bỏ trống = CT-<mã phân loại thành phẩm>. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, { message: 'code chỉ gồm chữ, số, . _ -' })
  code?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  outputVariantId: number;

  @Matches(DECIMAL, { message: 'outputQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  outputQuantity: string;

  @ValidateNested({ each: true })
  @Type(() => BomLineDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  lines: BomLineDto[];

  /** Lập công thức cho yêu cầu này (manufacturing_requests.id); thành phẩm phải trùng. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  requestId?: number;
}

export class UpdateBomDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  outputVariantId?: number;

  @IsOptional()
  @Matches(DECIMAL, { message: 'outputQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  outputQuantity?: string;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => BomLineDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  lines?: BomLineDto[];
}

export class OrderListQueryDto {
  @IsOptional()
  @IsIn(['DRAFT', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class CreateOrderDto {
  /** Công thức ĐANG ÁP DỤNG (id ở manufacturing-services). */
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  bomId: string;

  @Matches(DECIMAL, { message: 'plannedQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  plannedQuantity: string;

  /** Kho xuất vật tư (warehouses.warehouse_id). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  materialWarehouseId: number;

  /** Kho nhập thành phẩm (warehouses.warehouse_id). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  outputWarehouseId: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

/**
 * Hoàn thành lệnh: nhập thành phẩm thực tế (một phiếu nhập) rồi đóng lệnh.
 * Số lượng thực tế được phép khác kế hoạch.
 */
export class FinishOrderDto {
  @Matches(DECIMAL, { message: 'goodQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  goodQuantity: string;

  @IsOptional()
  @Matches(/^\d{1,14}(\.\d{1,6})?$/, {
    message: 'scrapQuantity phải là số ≥ 0, tối đa 6 chữ số thập phân',
  })
  scrapQuantity?: string;

  /** Số lô thành phẩm. */
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, { message: 'Số lô chỉ gồm chữ, số, . _ -' })
  batchNumber: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'manufacturedOn dạng YYYY-MM-DD' })
  manufacturedOn?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'expiresOn dạng YYYY-MM-DD' })
  expiresOn?: string;
}

export class ApproveBomDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  note?: string;

  /** ADMIN chỉnh % hao hụt từng dòng lúc duyệt (chỉ gửi dòng đổi). */
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ApproveBomLineDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  lines?: ApproveBomLineDto[];
}

export class RejectBomDto {
  @IsString()
  @IsNotEmpty({ message: 'Cần ghi lý do trả lại' })
  @MaxLength(2000)
  note: string;
}

export class ApproveBomLineDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lineNo: number;

  /** % hao hụt mới, 0 ≤ x < 100. */
  @Matches(/^\d{1,2}(\.\d{1,6})?$/, { message: 'scrapPercent phải từ 0 đến dưới 100' })
  scrapPercent: string;
}

// ---------------- yêu cầu lập công thức ----------------

export class CreateRequestDto {
  /** Thành phẩm (product_details.product_detail_id) chưa có công thức. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @Matches(DECIMAL, { message: 'plannedQuantity phải là số dương, tối đa 6 chữ số thập phân' })
  plannedQuantity: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  materialWarehouseId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  outputWarehouseId: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class RequestListQueryDto {
  @IsOptional()
  @IsIn(['WAITING_BOM', 'ORDERED', 'CANCELLED'])
  status?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class CancelRequestDto {
  @IsString()
  @IsNotEmpty({ message: 'Cần ghi lý do huỷ' })
  @MaxLength(2000)
  reason: string;
}

export class RequestCreateOrderDto {
  /** Công thức ĐANG ÁP DỤNG; bỏ trống = công thức đã gắn với yêu cầu. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  bomId?: string;
}

// ---------------- đề xuất vật tư ----------------

/** multipart/form-data (ảnh ở field "image") hoặc JSON. */
export class CreateMaterialProposalDto {
  @IsString()
  @IsNotEmpty({ message: 'Cần nhập tên vật tư' })
  @MaxLength(255)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  unitId: number;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  specification?: string;

  @IsString()
  @IsNotEmpty({ message: 'Cần ghi lý do đề xuất' })
  @MaxLength(2000)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  referenceUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierReference?: string;
}

export class ProposalListQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED'])
  status?: string;

  /** true = chỉ đề xuất của tôi. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  mine?: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class ReviewProposalDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  note?: string;
}
