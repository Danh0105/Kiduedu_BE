import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** Tháng tính KPI, dạng YYYY-MM; bỏ trống = tháng hiện tại (giờ Việt Nam). */
export class MonthQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month phải có dạng YYYY-MM' })
  month?: string;
}

export class SalePageQueryDto extends MonthQueryDto {
  @IsOptional()
  @IsString()
  keyword?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

/** Sale nhập khách mình giới thiệu. */
export class CreateSaleCustomerDto {
  @IsString()
  @IsNotEmpty({ message: 'Họ tên không được để trống' })
  @MaxLength(100)
  fullName: string;

  @IsString()
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  email?: string;
}

/** Admin gán / bỏ sale giới thiệu cho khách. saleId = null: bỏ gán. */
export class AssignSaleDto {
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  saleId: number | null;
}
