import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateOptionDto {
  @IsInt()
  nodeId: number;

  @IsString()
  @MaxLength(255)
  label: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nextNodeKey?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}
