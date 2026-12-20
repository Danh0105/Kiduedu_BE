import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsNumber, IsString, MaxLength, Min } from 'class-validator';

export class CreatePrizeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  quantity: number;

  /** Tỷ lệ trúng (VD: 0.1 = 10%). */
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  probability: number;
}
