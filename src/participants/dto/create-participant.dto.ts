import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** FE còn gửi email nhưng service bỏ qua nên không khai báo. */
export class CreateParticipantDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập tên khách mời' })
  @MaxLength(100)
  fullName: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  position?: string;
}
