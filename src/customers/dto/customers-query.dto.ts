import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CustomerType } from '../entities/customer.entity';

export class CustomersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  keyword?: string;

  @Transform(({ value }: { value: unknown }) => (value === '' ? undefined : value))
  @IsOptional()
  @IsEnum(CustomerType)
  customerType?: CustomerType;

  /** true: có tài khoản; false: khách vãng lai. */
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' || value === '1' || value === true
      ? true
      : value === 'false' || value === '0' || value === false
        ? false
        : undefined,
  )
  @IsOptional()
  @IsBoolean()
  hasAccount?: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
