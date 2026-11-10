import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DataSource } from 'typeorm';
import { Product } from '../src/products/entities/product.entity';
import { ProductVariant } from '../src/product-variant/entities/product-variant.entity';
import { ProductVariantInventory } from '../src/inventory/entities/product-variant-inventory.entity';
import { InventoryReceipt } from '../src/inventory-receipt/entities/inventory-receipt.entity';
import { InventoryService } from '../src/inventory/inventory.service';
import { Warehouse } from '../src/warehouse/warehouse.entity';
import { ValidationPipe } from '@nestjs/common';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer()).get('/').expect(200).expect('Hello World!');
  });

  it('lists products and rejects invalid pagination', async () => {
    await request(app.getHttpServer()).get('/products?page=1&limit=5').expect(200);
    await request(app.getHttpServer()).get('/products?page=0').expect(400);
  });

  it('imports and exports stock atomically and rolls back an insufficient-stock movement', async () => {
    const ds = app.get(DataSource);
    const runner = ds.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const manager = runner.manager;
      const product = await manager.save(
        manager.create(Product, { productName: 'Inventory test', status: 1 }),
      );
      const variant = await manager.save(
        manager.create(ProductVariant, {
          productId: product.productId,
          variantName: 'Test variant',
        }),
      );
      const warehouse = await manager.save(
        manager.create(Warehouse, {
          warehouseCode: `T${Date.now()}`,
          warehouseName: 'Test warehouse',
        }),
      );
      const service = app.get(InventoryService);
      const movement = {
        date: new Date(),
        warehouseId: warehouse.warehouseId,
        items: [{ variantId: variant.variantId, quantity: 10, unitCost: 100 }],
      };
      await service.create({ ...movement, type: 'import' }, manager);
      await service.create(
        { ...movement, type: 'export', items: [{ ...movement.items[0], quantity: 3 }] },
        manager,
      );
      const where = { variantId: variant.variantId, warehouseId: warehouse.warehouseId };
      expect((await manager.findOneByOrFail(ProductVariantInventory, where)).stockQuantity).toBe(7);
      const before = await manager.count(InventoryReceipt);
      await expect(
        manager.transaction((inner) => service.create({ ...movement, type: 'export' }, inner)),
      ).rejects.toThrow('Insufficient stock');
      expect(await manager.count(InventoryReceipt)).toBe(before);
      expect((await manager.findOneByOrFail(ProductVariantInventory, where)).stockQuantity).toBe(7);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('creates product variants and prevents updating another product’s variant', async () => {
    const http = app.getHttpServer();
    const ds = app.get(DataSource);
    const ids: number[] = [];
    try {
      for (let i = 0; i < 2; i++) {
        const result = await request(http)
          .post('/products')
          .send({
            productName: `Product test ${Date.now()} ${i}`,
            variants: [{ variantName: 'Standard', prices: [{ price: 125, priceType: 'base' }] }],
          })
          .expect(201);
        ids.push(result.body.productId);
      }
      const detail = await request(http).get(`/products/${ids[0]}`).expect(200);
      expect(detail.body.data.variants).toHaveLength(1);
      expect(detail.body.data.variants[0].productId).toBe(ids[0]);
      await request(http)
        .put(`/products/${ids[1]}`)
        .send({
          productName: 'Must roll back',
          variants: [
            { variantId: detail.body.data.variants[0].variantId, variantName: 'Invalid owner' },
          ],
        })
        .expect(400);
      const unchanged = await ds.getRepository(Product).findOneByOrFail({ productId: ids[1] });
      expect(unchanged.productName).not.toBe('Must roll back');
    } finally {
      for (const productId of ids) await ds.getRepository(Product).delete(productId);
    }
  });

  afterAll(async () => {
    await app?.close();
  });
});
