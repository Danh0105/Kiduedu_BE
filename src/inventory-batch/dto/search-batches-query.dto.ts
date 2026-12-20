import { IsOptional, IsString, MaxLength } from 'class-validator';

export class SearchBatchesQueryDto {
  /** Số lô, tên sản phẩm hoặc mã chi tiết; trống → []. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;
}
