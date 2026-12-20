import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsString, Max, MaxLength, Min } from 'class-validator';

/** POST /vietqr/generate */
export class GenerateVietQrDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  orderId: number;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount: number;

  @IsString()
  @MaxLength(255)
  purpose: string;
}
