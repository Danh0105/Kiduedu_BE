import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ChatbotMenuDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  key?: string;
}
