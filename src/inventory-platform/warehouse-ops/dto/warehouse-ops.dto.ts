import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  IsISO8601,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { toOptionalNumber, toOptionalValue } from 'src/inventory/dto/query-transforms';
import { ADJUSTMENT_REASONS, SETTABLE_BATCH_STATUSES } from '../warehouse-ops.labels';

export const NEXT_NUMBER_KINDS = ['receipt', 'issue', 'transfer'] as const;

// ------------------------------------------------------------------ chứng từ
export class ListDocumentsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  type?: string;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  warehouseId?: number;

  @Transform(toOptionalValue)
  @IsOptional()
  @IsISO8601({}, { message: 'from phải có dạng YYYY-MM-DD' })
  from?: string;

  @Transform(toOptionalValue)
  @IsOptional()
  @IsISO8601({}, { message: 'to phải có dạng YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  /** Service kẹp 1..200 (mặc định 50). */
  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class NextNumberQueryDto {
  @IsIn(NEXT_NUMBER_KINDS, { message: 'Loại phiếu không hợp lệ' })
  kind: (typeof NEXT_NUMBER_KINDS)[number];
}

export class ReverseDocumentDto {
  /** Bắt buộc ở service (thông báo "Nhập lý do đảo chứng từ"). */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  reasonCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

// ------------------------------------------------------------------ điều chỉnh
export class AdjustmentItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  variantId: number;

  @IsIn(['IN', 'OUT'], { message: 'direction phải là IN hoặc OUT' })
  direction: 'IN' | 'OUT';

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  quantity: number;

  /** '' → không chọn lô (platform tự chọn). */
  @Transform(toOptionalValue)
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;
}

export class CreateAdjustmentDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  warehouseId: number;

  @IsIn(ADJUSTMENT_REASONS, { message: `Lý do phải là ${ADJUSTMENT_REASONS.join(', ')}` })
  reasonCode: (typeof ADJUSTMENT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Thêm ít nhất một dòng' })
  @ValidateNested({ each: true })
  @Type(() => AdjustmentItemDto)
  items: AdjustmentItemDto[];
}

// ------------------------------------------------------------------ kiểm kê
export class CreateStocktakeDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  warehouseId: number;

  /** Trống → kiểm toàn kho. */
  @IsOptional()
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  productDetailIds?: number[];

  /** false → không khoá xuất nhập (mặc định khoá). */
  @IsOptional()
  @IsBoolean()
  freeze?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class ListStocktakesQueryDto {
  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  warehouseId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;
}

/** Một số đếm: theo dòng có sẵn (lineId) hoặc hàng ngoài danh sách (productDetailId [+ batchId]). */
export class StocktakeCountDto {
  @Transform(toOptionalValue)
  @IsOptional()
  @IsUUID()
  lineId?: string;

  @Transform(toOptionalNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  productDetailId?: number;

  @Transform(toOptionalValue)
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'Số đếm không hợp lệ' })
  @Min(0, { message: 'Số đếm không hợp lệ' })
  countedQuantity: number;
}

export class StocktakeCountsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Chưa có số đếm' })
  @ValidateNested({ each: true })
  @Type(() => StocktakeCountDto)
  counts: StocktakeCountDto[];
}

export class StocktakeCompleteDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class StocktakeCancelDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

// ------------------------------------------------------------------ lô
export class SetBatchStatusDto {
  @IsIn(SETTABLE_BATCH_STATUSES, {
    message: `Trạng thái lô phải là ${SETTABLE_BATCH_STATUSES.join(', ')}`,
  })
  status: (typeof SETTABLE_BATCH_STATUSES)[number];

  @Type(() => Number)
  @IsInt({ message: 'Thiếu version của lô' })
  @Min(1, { message: 'Thiếu version của lô' })
  version: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}
