import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AdminAction } from '../action.enum';
import { AdminModule } from '../module.enum';

/** Admin UI gửi filter rỗng ("") khi chưa chọn → coi như không lọc. */
const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const toOptionalNumber = ({ value }: { value: unknown }) =>
  value === '' || value === null || value === undefined ? undefined : Number(value);

export class ActivityLogQueryDto {
  @IsOptional()
  @Transform(toOptionalNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @IsInt()
  @Min(1)
  adminId?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(Object.values(AdminAction))
  action?: AdminAction;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(Object.values(AdminModule))
  module?: AdminModule;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsDateString()
  from?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsDateString()
  to?: string;
}
