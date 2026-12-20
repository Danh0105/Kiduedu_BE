import { IsOptional, IsString, IsInt, MaxLength } from 'class-validator';

export class UpdateOptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nextNodeKey?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}
