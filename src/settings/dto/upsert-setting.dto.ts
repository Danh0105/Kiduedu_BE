import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';

export class UpsertSettingDto {
  /** Cột text: số/boolean được chuyển thành chuỗi như trước khi lưu. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'number' || typeof value === 'boolean' ? String(value) : value,
  )
  @IsString({ message: 'value phải là chuỗi' })
  value: string;
}
