import { jest } from '@jest/globals';
import { In } from 'typeorm';
import { Image } from '../images/image.entity';
import { Product } from './entities/product.entity';
import { ProductService } from './product.service';

describe('ProductService image updates (bảng images dùng chung)', () => {
  // Người tạo sản phẩm (created_by = 7) được sửa.
  const req = { user: { user_id: 7, role: { id: 3, name: 'staff' } } };
  const img = (id: number, url: string) =>
    ({ id, refTable: 'products', refId: 10, url, status: 'USE' }) as Image;

  const buildService = (
    currentImages: Image[],
    image: string | null = null,
    categoryId: number | null = 5,
  ) => {
    const product = { productId: 10, status: 4, image, categoryId } as Product;
    const saved: Image[] = [];
    const manager = {
      findOne: jest.fn(async (entity: unknown) => (entity === Product ? product : null)),
      find: jest.fn(async () => currentImages),
      merge: jest.fn((_entity, target, fields) => Object.assign(target, fields)),
      save: jest.fn(async (entity: object) => {
        if ('url' in entity) saved.push(entity as Image);
        return entity;
      }),
      update: jest.fn(async () => undefined),
      create: jest.fn((_entity, fields) => fields),
      query: jest.fn<(sql?: unknown) => Promise<{ created_by: number }[]>>(async () => [
        { created_by: 7 },
      ]),
    };
    const dataSource = {
      transaction: jest.fn(async (callback: (m: typeof manager) => unknown) => callback(manager)),
      manager,
    };
    const uploadService = { uploadFile: jest.fn(async () => '/uploads/new-image.png') };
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

  it('manifest: xoá mềm ảnh bị bỏ, thêm ảnh mới, ảnh chính → products.image', async () => {
    const { service, manager, saved, uploadService } = buildService(
      [img(1, '/old-1.png'), img(2, '/old-2.png')],
      '/old-1.png',
    );
    const file = {
      fieldname: 'newImages',
      originalname: 'n.png',
      buffer: Buffer.from('x'),
    } as Express.Multer.File;

    await service.update(
      10,
      { imageManifest: [{ imageId: 1 }, { newImageIndex: 0, isPrimary: true }] },
      [file],
      req,
    );

    expect(manager.update).toHaveBeenCalledWith(
      Image,
      { refTable: 'products', refId: 10, status: 'USE', id: In([2]) },
      { status: 'DELETE', updatedBy: 7 },
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      refTable: 'products',
      refId: 10,
      url: '/uploads/new-image.png',
      status: 'USE',
      createdBy: 7,
    });
    expect(uploadService.uploadFile).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledWith(
      Product,
      { productId: 10 },
      { image: '/uploads/new-image.png', updatedBy: 7 },
    );
  });

  it('manifest rỗng → xoá mềm hết ảnh, bỏ ảnh đại diện', async () => {
    const { service, manager, saved } = buildService([img(1, '/old.png')], '/old.png');
    await service.update(10, { imageManifest: [] }, [], req);
    expect(manager.update).toHaveBeenCalledWith(
      Image,
      { refTable: 'products', refId: 10, status: 'USE', id: In([1]) },
      { status: 'DELETE', updatedBy: 7 },
    );
    expect(saved).toHaveLength(0);
    expect(manager.update).toHaveBeenCalledWith(
      Product,
      { productId: 10 },
      { image: null, updatedBy: 7 },
    );
  });

  it('FE cũ gửi images rỗng → giữ nguyên', async () => {
    const { service, manager } = buildService([img(1, '/old.png')], '/old.png');
    await service.update(10, { images: [] }, [], req);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('FE cũ đặt ảnh chính → chỉ đổi products.image', async () => {
    const { service, manager, saved } = buildService(
      [img(1, '/a.png'), img(2, '/b.png')],
      '/a.png',
    );
    await service.update(10, { images: [{ imageId: 2, isPrimary: true }] }, [], req);
    expect(saved).toHaveLength(0);
    expect(manager.update).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledWith(
      Product,
      { productId: 10 },
      { image: '/b.png', updatedBy: 7 },
    );
  });

  it('forbids non-owner non-admin users', async () => {
    const { service } = buildService([]);
    await expect(
      service.update(10, { images: [] }, [], {
        user: { user_id: 8, role: { id: 3, name: 'staff' } },
      }),
    ).rejects.toThrow('Chỉ admin hoặc người tạo');
  });

  describe('danh mục bắt buộc', () => {
    it('tạo sản phẩm không có danh mục → 400', async () => {
      const { service } = buildService([]);
      await expect(service.create({ productName: 'A' }, [], req)).rejects.toThrow(
        'Sản phẩm phải thuộc một danh mục',
      );
    });

    it('sửa: gửi categoryId rỗng (DTO chuyển thành null) → 400', async () => {
      const { service } = buildService([]);
      await expect(service.update(10, { categoryId: null }, [], req)).rejects.toThrow(
        'Sản phẩm phải thuộc một danh mục',
      );
    });

    it('sửa sản phẩm cũ chưa có danh mục mà không chọn → 400', async () => {
      const { service } = buildService([], null, null);
      await expect(service.update(10, { productName: 'B' }, [], req)).rejects.toThrow(
        'Sản phẩm phải thuộc một danh mục',
      );
    });

    it('sửa: danh mục không tồn tại → 400', async () => {
      const { service, manager } = buildService([]);
      manager.query.mockImplementation(async (sql: unknown) =>
        String(sql).includes('FROM categories') ? [] : [{ created_by: 7 }],
      );
      await expect(service.update(10, { categoryId: 99 }, [], req)).rejects.toThrow(
        'Danh mục không tồn tại',
      );
    });
  });
});
