import {
  IsNumber,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
  IsArray,
  ArrayNotEmpty,
  IsIn,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class IssueItemDto {
  @IsInt()
  @Min(1)
  variantId: number;

  @IsInt()
  @Min(1)
  quantity: number;

  /** Lô platform (uuid); không có → platform tự chọn FEFO/FIFO. */
  @IsOptional()
  @IsUUID()
  batchId?: string;
}

export class CreateIssueDto {
  @IsInt()
  @Min(1)
  warehouseId: number;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => IssueItemDto)
  items: IssueItemDto[];

  @IsOptional()
  @IsNumber()
  createdBy?: number;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsIn(['ORDER', 'PURCHASE_ORDER', 'OTHER'])
  referenceType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  referenceNo?: string;

  @IsOptional()
  @IsIn(['ISSUE', 'DISPOSAL', 'SUPPLIER_RETURN'])
  issueType?: 'ISSUE' | 'DISPOSAL' | 'SUPPLIER_RETURN';
}
