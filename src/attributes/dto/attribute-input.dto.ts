import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ATTRIBUTE_DATA_TYPES } from 'src/products/entities/attribute.entity';
import type { AttributeDataType } from 'src/products/entities/attribute.entity';
import { ToUpperCase } from 'src/products/dto/validators';

/** Giá trị (option) của thuộc tính kiểu chọn. Nhãn/giá trị dài quá 100 ký tự bị cắt (như cũ). */
export class OptionInputDto {
  @IsOptional() @IsString() @MaxLength(255) value?: string;
  @IsOptional() @IsString() @MaxLength(255) label?: string;
  /** null / '' = bỏ màu. */
  @ValidateIf((o: OptionInputDto) => o.colorHex != null && o.colorHex !== '')
  @IsString()
  @Matches(/^#[0-9a-fA-F]{3,8}$/, { message: 'colorHex không hợp lệ' })
  colorHex?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
}

/** Body tạo / sửa thuộc tính EAV (POST /attributes, PATCH /attributes/:id). */
export class AttributeInputDto {
  @IsOptional() @IsString() @MaxLength(64) code?: string;
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @ToUpperCase() @IsIn(ATTRIBUTE_DATA_TYPES) dataType?: AttributeDataType;
  @IsOptional() @IsString() @MaxLength(20) unit?: string | null;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
  /** Chỉ dùng khi tạo thuộc tính kiểu chọn. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OptionInputDto)
  options?: OptionInputDto[];
}

/** GET /attributes?q=&status= */
export class ListAttributesQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
}
