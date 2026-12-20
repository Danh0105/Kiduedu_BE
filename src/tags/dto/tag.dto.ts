import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** GET /tags?q=&status=1|0|all */
export class ListTagsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['0', '1', 'all']) status?: '0' | '1' | 'all';
}

/** POST /tags — { name }: "A, B" tạo 2 tag. Service kiểm độ dài từng tên. */
export class CreateTagDto {
  @IsString() @MaxLength(2000) name: string;
}

/** PATCH /tags/:id — { name?, status? } */
export class UpdateTagDto {
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
}

/** POST /tags/:id/merge — { targetId } */
export class MergeTagDto {
  @Type(() => Number) @IsInt({ message: 'targetId là bắt buộc' }) @Min(1) targetId: number;
}

/** POST /tags/:id/split — { names?: string[] | string }; bỏ trống thì tách tên hiện tại. */
export class SplitTagDto {
  @IsOptional() @IsString({ each: true }) @MaxLength(255, { each: true }) names?: string[] | string;
}
