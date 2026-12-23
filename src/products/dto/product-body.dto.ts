import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DetailInputDto } from 'src/product-details/dto/detail-input.dto';
import { IsJsonOrString, JsonArrayOf, ToBoolean, ToNullableNumber } from './validators';

const INVALID_VARIANTS_JSON = 'variants must be valid JSON';
const INVALID_IMAGES_JSON = 'Image metadata and variants must be valid JSON';

/** HDSD sản phẩm (cột user_manual). */
export interface UserManualInput {
  pdf?: string;
  video?: string;
  steps?: string[];
}

/** Một phần tử imageManifest: ảnh cũ giữ lại ({ imageId }) hoặc ảnh mới ({ newImageIndex }). */
export class ImageManifestItemDto {
  @IsOptional() @Type(() => Number) @IsInt() imageId?: number | null;
  @IsOptional() @IsInt() newImageIndex?: number;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
}

/** Phần tử images (FE cũ): chọn ảnh đại diện trong các ảnh đang có. */
export class LegacyImageDto {
  @IsOptional() @Type(() => Number) @IsInt() imageId?: number;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
}

/**
 * Body tạo / sửa sản phẩm (multipart/form-data hoặc JSON). Mảng/object đến dạng chuỗi JSON từ FormData:
 * variants/details/imageManifest/images được parse tại đây; userManual/cautionNotes/tags giữ nguyên
 * cho service parse (giữ message lỗi cũ). Mọi trường tuỳ chọn — service kiểm trường bắt buộc.
 */
export class ProductBodyDto {
  @IsOptional() @IsString() @MaxLength(255) productName?: string;
  /** Tên cũ của productName. */
  @IsOptional() @IsString() @MaxLength(255) product_name?: string;
  @IsOptional() @IsString() shortDescription?: string | null;
  @IsOptional() @IsString() longDescription?: string | null;
  @IsOptional() @IsString() origin?: string | null;
  @IsOptional() @IsString() @MaxLength(255) slug?: string;

  /** Bit cờ: 1 = mới, 2 = nổi bật, 4 = hiển thị. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(7) status?: number;

  /** Cân nặng (gram) / kích thước (cm) đóng gói; '' → null (chưa khai báo). Giới hạn theo GHN. */
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) @Max(50_000) weightGram?: number | null;
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) @Max(200) lengthCm?: number | null;
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) @Max(200) widthCm?: number | null;
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) @Max(200) heightCm?: number | null;

  /** '' / 'null' → null → service báo "Sản phẩm phải thuộc một danh mục". */
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) categoryId?: number | null;
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) category_id?: number | null;

  /** '' / 'null' → bỏ thương hiệu. */
  @IsOptional() @ToNullableNumber() @IsInt() @Min(1) brandId?: number | null;

  @IsOptional() @ToBoolean() @IsBoolean() featured?: boolean;

  /** JSON { pdf, video, steps } (chuỗi từ FormData hoặc object). */
  @IsOptional() @IsJsonOrString() userManual?: string | UserManualInput | null;
  /** JSON string[] (chuỗi từ FormData hoặc mảng). */
  @IsOptional() @IsJsonOrString() cautionNotes?: string | string[];
  /** Tên tag Highlight: chuỗi JSON hoặc mảng tên / { name }. */
  @IsOptional() @IsJsonOrString() tags?: string | (string | { name?: string })[];

  /** Chỉ số ảnh đại diện trong newImages (POST); -1 = không chọn. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(-1) primaryImageIndex?: number;

  @IsOptional()
  @JsonArrayOf(DetailInputDto, INVALID_VARIANTS_JSON)
  @IsArray()
  @ValidateNested({ each: true })
  variants?: DetailInputDto[];
  /** Tên mới của variants. */
  @IsOptional()
  @JsonArrayOf(DetailInputDto, INVALID_VARIANTS_JSON)
  @IsArray()
  @ValidateNested({ each: true })
  details?: DetailInputDto[];

  @IsOptional()
  @JsonArrayOf(ImageManifestItemDto, INVALID_IMAGES_JSON)
  @IsArray({ message: 'imageManifest must be an array' })
  @ValidateNested({ each: true })
  imageManifest?: ImageManifestItemDto[];
  @IsOptional()
  @JsonArrayOf(LegacyImageDto, INVALID_IMAGES_JSON)
  @IsArray({ message: 'images must be an array' })
  @ValidateNested({ each: true })
  images?: LegacyImageDto[];
}

/** GET /products/admin-inventory-receipt */
export class InventoryReceiptProductQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
  @IsOptional() @IsString() @MaxLength(255) q?: string;
}

/** GET /products/admin-inventory-skus */
export class InventorySkuQueryDto {
  @IsOptional() @IsString() @MaxLength(255) q: string = '';
  /** Service giới hạn 1–50. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 30;
}
