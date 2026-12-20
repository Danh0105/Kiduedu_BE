import { IsDateString, IsOptional } from 'class-validator';

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD cho các thống kê đơn hàng (dashboard). */
export class OrderRangeQueryDto {
  @IsOptional()
  @IsDateString({}, { message: 'from phải là ngày (YYYY-MM-DD)' })
  from?: string;

  @IsOptional()
  @IsDateString({}, { message: 'to phải là ngày (YYYY-MM-DD)' })
  to?: string;
}
