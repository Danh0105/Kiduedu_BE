import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { ManufacturingService, actorUserId } from './manufacturing.service';

const row = (id: number, isMaterial: boolean) => ({
  variant_id: id,
  variant_name: 'Mặc định',
  barcode: null,
  product_id: id * 10,
  product_name: 'SP ' + id,
  unit_code: 'kg',
  unit_name: 'Kilogram',
  allows_fraction: true,
  is_material: isMaterial,
});

function setup(rows: any[]) {
  const db = { query: jest.fn(async () => rows) };
  const client = {
    post: jest.fn(async (_p: string, body: any) => ({
      id: 'b1',
      status: 'DRAFT',
      createdBy: '7@kidoedu-be',
      ...body,
      lines: [],
    })),
    get: jest.fn(),
  };
  const links = { ensureVariant: jest.fn(async (v: number) => 'item-' + v) };
  return {
    svc: new ManufacturingService(db as any, client as any, links as any),
    db,
    client,
    links,
  };
}

describe('actorUserId', () => {
  it('lấy user id từ "id@app"', () => {
    expect(actorUserId('12@kidoedu-be')).toBe(12);
    expect(actorUserId('kidoedu-be')).toBeNull();
    expect(actorUserId(null)).toBeNull();
  });
});

describe('ManufacturingService.create', () => {
  const dto = {
    name: 'Bánh',
    outputVariantId: 1,
    outputQuantity: '10',
    lines: [{ variantId: 2, quantity: '1.5' }],
  };

  it('từ chối vật tư không thuộc danh mục Vật tư', async () => {
    const { svc, client } = setup([row(1, false), row(2, false)]);
    await expect(svc.create(dto, 7)).rejects.toThrow(BadRequestException);
    expect(client.post).not.toHaveBeenCalled();
  });

  it('từ chối vật tư lặp', async () => {
    const { svc } = setup([row(1, false), row(2, true)]);
    await expect(svc.create({ ...dto, lines: [dto.lines[0], dto.lines[0]] }, 7)).rejects.toThrow(
      /lặp/,
    );
  });

  it('đổi phân loại → mặt hàng kho, mã mặc định CT-<thành phẩm>, gửi kèm người tạo', async () => {
    const { svc, client } = setup([row(1, false), row(2, true)]);
    await svc.create(dto, 7);
    expect(client.post).toHaveBeenCalledWith(
      '/v1/boms',
      {
        code: 'CT-1',
        name: 'Bánh',
        outputItemId: 'item-1',
        outputQuantity: '10',
        lines: [{ itemId: 'item-2', quantity: '1.5' }],
      },
      7,
    );
  });
});

describe('ManufacturingService.approve', () => {
  it('chỉ duyệt công thức đang chờ duyệt', async () => {
    const { svc, client } = setup([]);
    client.get.mockResolvedValue({ id: 'b1', status: 'DRAFT' });
    await expect(svc.approve('b1', {}, 1)).rejects.toThrow(/chờ duyệt/);
    expect(client.post).not.toHaveBeenCalled();
  });
});
