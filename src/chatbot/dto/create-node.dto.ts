import { IsBoolean, IsOptional, IsString, IsNotEmpty, MaxLength } from 'class-validator';

export class CreateNodeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  key: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsBoolean()
  isStart?: boolean;
}
