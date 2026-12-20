import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ArgumentMetadata } from '@nestjs/common';
import { DetailInputDto } from 'src/product-details/dto/detail-input.dto';
import { ProductBodyDto } from './product-body.dto';

// Cùng cấu hình ValidationPipe toàn cục trong main.ts.
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: false });
const meta: ArgumentMetadata = { type: 'body', metatype: ProductBodyDto };
const run = (body: Record<string, unknown>) =>
  pipe.transform(body, meta) as Promise<ProductBodyDto>;

describe('ProductBodyDto (multipart/form-data)', () => {
  it('parse variants / imageManifest từ chuỗi JSON và giữ các trường service dùng', async () => {
    const dto = await run({
      productName: 'Áo',
      categoryId: '5',
      status: '5',
      createdBy: '1', // client gửi nhưng service không dùng → bị bỏ
      tags: '["Mới"]',
      variants: JSON.stringify([
        {
          productDetailId: 3,
          name: 'Đỏ',
          unitId: '2',
          trackingType: 'serial',
          requireExpiry: 'true',
          endPromo: true,
          attributes: [{ attributeId: 1, optionId: 'red' }],
          prices: [{ price: '1000', priceType: 'promo', startAt: '2026-12-01T00:00:00.000Z' }],
        },
      ]),
      imageManifest: '[{"imageId":"1","isPrimary":true},{"newImageIndex":0}]',
    });
    expect(dto).toMatchObject({ productName: 'Áo', categoryId: 5, status: 5, tags: '["Mới"]' });
    expect(dto).not.toHaveProperty('createdBy');
    expect(dto.variants?.[0]).toBeInstanceOf(DetailInputDto);
    expect(dto.variants?.[0]).toMatchObject({
      productDetailId: 3,
      unitId: 2,
      trackingType: 'SERIAL',
      requireExpiry: true,
      endPromo: true,
      attributes: [{ attributeId: 1, optionId: 'red' }],
      prices: [{ price: 1000, priceType: 'promo' }],
    });
    expect(dto.imageManifest).toMatchObject([
      { imageId: 1, isPrimary: true },
      { newImageIndex: 0 },
    ]);
  });

  it("categoryId '' → null (service báo thiếu danh mục)", async () => {
    const dto = await run({ category_id: '' });
    expect(dto.category_id).toBeNull();
  });

  it('JSON hỏng → 400 với message cũ', async () => {
    await expect(run({ variants: '[{' })).rejects.toThrow('variants must be valid JSON');
    await expect(run({ imageManifest: 'x' })).rejects.toThrow(
      'Image metadata and variants must be valid JSON',
    );
  });

  it('giá / trạng thái sai → 400', async () => {
    await expect(run({ variants: [{ prices: [{ price: -1 }] }] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(run({ status: '9' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(run({ variants: [{ trackingType: 'BOX' }] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
