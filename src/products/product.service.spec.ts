import { jest } from '@jest/globals';
import { ProductImage } from '../product-image/product-image.entity';
import { Product } from './entities/product.entity';
import { ProductService } from './product.service';

describe('ProductService image updates', () => {
  // Người tạo sản phẩm (created_by = 7) được sửa.
  const req = { user: { user_id: 7, role: { id: 3, name: 'staff' } } };
  const buildService = (currentImages: ProductImage[]) => {
    const product = { productId: 10, status: 4 } as Product;
    const saved: ProductImage[] = [];
    const manager = {
      findOne: jest.fn(async (entity: unknown) => (entity === Product ? product : null)),
      find: jest.fn(async () => currentImages),
      merge: jest.fn((_entity, target, fields) => Object.assign(target, fields)),
      save: jest.fn(async (entity) => {
        if ('imageUrl' in entity) saved.push(entity);
        return entity;
      }),
      remove: jest.fn(async () => undefined),
      create: jest.fn((_entity, fields) => fields),
      count: jest.fn(async () => currentImages.length),
      query: jest.fn(async () => [{ created_by: 7 }]),
    };
    const dataSource = {
      transaction: jest.fn(async (callback) => callback(manager)),
    };
    const uploadService = {
      uploadFile: jest.fn(async () => '/uploads/new-image.png'),
    };
    const repo = { findOne: jest.fn(async () => product) };
    const details = {
      saveDetails: jest.fn(async () => []),
      syncPlatform: jest.fn(async () => undefined),
      decorateProduct: jest.fn(async (p) => p),
    };
    const service = new ProductService(
      repo as never,
      dataSource as never,
      uploadService as never,
      details as never,
    );

    return { service, manager, saved, uploadService };
  };

  it('removes omitted images and can make a newly uploaded image primary', async () => {
    const kept = {
      imageId: 1,
      productId: 10,
      imageUrl: '/uploads/old-1.png',
      isPrimary: true,
      sortOrder: 0,
    } as ProductImage;
    const removed = {
      imageId: 2,
      productId: 10,
      imageUrl: '/uploads/old-2.png',
      isPrimary: false,
      sortOrder: 1,
    } as ProductImage;
    const { service, manager, saved, uploadService } = buildService([kept, removed]);
    const file = {
      fieldname: 'newImages',
      originalname: 'new-image.png',
      buffer: Buffer.from('image'),
    } as Express.Multer.File;

    await service.update(
      10,
      {
        imageManifest: [
          { imageId: 1, isPrimary: false, altText: 'old' },
          { newImageIndex: 0, isPrimary: true, altText: 'new' },
        ],
      },
      [file],
      req,
    );

    expect(manager.remove).toHaveBeenCalledWith([removed]);
    expect(kept).toMatchObject({ isPrimary: false, sortOrder: 0, altText: 'old' });
    expect(saved[1]).toMatchObject({
      productId: 10,
      imageUrl: '/uploads/new-image.png',
      isPrimary: true,
      sortOrder: 1,
      altText: 'new',
    });
    expect(uploadService.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('removes every existing image when the manifest is empty', async () => {
    const existing = {
      imageId: 1,
      productId: 10,
      imageUrl: '/uploads/old.png',
    } as ProductImage;
    const { service, manager } = buildService([existing]);

    await service.update(10, { imageManifest: [] }, [], req);

    expect(manager.remove).toHaveBeenCalledWith([existing]);
  });

  it('preserves existing images for legacy clients submitting an empty metadata array', async () => {
    const existing = { imageId: 1, productId: 10 } as ProductImage;
    const { service, manager } = buildService([existing]);

    await service.update(10, { images: [] }, [], req);

    expect(manager.remove).not.toHaveBeenCalled();
  });
  it('forbids non-owner non-admin users', async () => {
    const { service } = buildService([]);
    await expect(
      service.update(10, { images: [] }, [], {
        user: { user_id: 8, role: { id: 3, name: 'staff' } },
      }),
    ).rejects.toThrow('Chỉ admin hoặc người tạo');
  });
});
