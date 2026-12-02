import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class CreateSupplierDto {
  @IsString() @IsNotEmpty() @MaxLength(255) supplierName: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  /** '' = xoá email (khi sửa). */
  @ValidateIf((o: { email?: string | null }) => o.email != null && o.email !== '')
  @IsEmail()
  @MaxLength(255)
  email?: string;
  @IsOptional() @IsString() @MaxLength(1000) address?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
