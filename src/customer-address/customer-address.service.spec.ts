import { jest } from '@jest/globals';
import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { Address } from 'src/users/entities/address.entity';
import { Customer } from 'src/customers/entities/customer.entity';
import type { CustomersService } from 'src/customers/customers.service';
import { CustomerAddressService } from './customer-address.service';
import { CreateCustomerAddressDto, UpdateCustomerAddressDto } from './dto/customer-address.dto';
import { CustomerAddress } from './entities/customer-address.entity';

const input = {
  fullName: 'Nguyễn An',
  phoneNumber: '+84912345678',
  street: '12 Nguyễn Huệ',
  ward: 'Bến Nghé',
  district: 'Quận 1',
  city: 'TP Hồ Chí Minh',
};

const manual = {
  full_name: input.fullName,
  phone_number: input.phoneNumber,
  street: input.street,
  ward: input.ward,
  district: input.district,
  city: input.city,
};

describe('CustomerAddressService', () => {
  const userId = 42;
  const customerId = 7;
  const address = (id: number, isDefault = false): CustomerAddress =>
    Object.assign(new CustomerAddress(), { ...input, customerId, id, isDefault });

  const repo = {
    find: jest.fn(),
    findBy: jest.fn<() => Promise<CustomerAddress[]>>(),
    findOneBy: jest.fn<() => Promise<CustomerAddress | null>>(),
    findOne: jest.fn<() => Promise<CustomerAddress | null>>(),
    countBy: jest.fn<() => Promise<number>>(),
    create: jest.fn((values: Partial<CustomerAddress>) =>
      Object.assign(new CustomerAddress(), values),
    ),
    merge: jest.fn((target: CustomerAddress, ...changes: Partial<CustomerAddress>[]) =>
      Object.assign(target, ...changes),
    ),
    save: jest.fn(async (row: CustomerAddress) => row),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const snapshots = {
    create: jest.fn((value: Partial<Address>) => Object.assign(new Address(), value)),
    save: jest.fn(async (row: Address) => Object.assign(row, { addressId: 91 })),
  };
  const customerRows = { findOne: jest.fn<() => Promise<{ id: number } | null>>() };
  const getRepository = (entity: unknown) => {
    if (entity === Customer) return customerRows;
    if (entity === Address) return snapshots;
    return repo;
  };
  const manager = { getRepository } as unknown as EntityManager;
  const transaction = jest.fn((run: (mgr: EntityManager) => Promise<unknown>) => run(manager));
  const forUser = jest.fn(async () => ({ id: customerId }) as Customer);
  const service = new CustomerAddressService(
    { transaction, getRepository, manager } as unknown as DataSource,
    { forUser } as unknown as CustomersService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    customerRows.findOne.mockResolvedValue({ id: customerId });
  });

  it('resolves the account customer and makes the first address default', async () => {
    repo.countBy.mockResolvedValue(0);
    await expect(service.create(userId, { ...input, isDefault: false })).resolves.toMatchObject({
      ...input,
      customerId,
      label: null,
      isDefault: true,
      createdBy: userId,
    });
    expect(forUser).toHaveBeenCalledWith(manager, userId);
    expect(customerRows.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: customerId }, lock: { mode: 'pessimistic_write' } }),
    );
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('lists only the customer book with default first, then newest', async () => {
    await service.list(userId);
    expect(repo.find).toHaveBeenCalledWith({
      where: { customerId },
      order: { isDefault: 'DESC', createdAt: 'DESC', id: 'DESC' },
    });
  });

  it('clears the old default before saving the new default', async () => {
    repo.findOneBy.mockResolvedValue(address(3));
    await expect(service.setDefault(userId, 3)).resolves.toMatchObject({ id: 3, isDefault: true });
    expect(repo.update).toHaveBeenCalledWith(
      { customerId, isDefault: true },
      { isDefault: false, updatedBy: userId },
    );
    expect(repo.update.mock.invocationCallOrder[0]).toBeLessThan(
      repo.save.mock.invocationCallOrder[0],
    );
  });

  it('promotes the newest remaining address after deleting the default', async () => {
    repo.findOneBy.mockResolvedValue(address(3, true));
    repo.findOne.mockResolvedValue(address(5));
    await service.remove(userId, 3);
    expect(repo.update).toHaveBeenCalledWith(
      { customerId, id: 5 },
      { isDefault: true, updatedBy: userId },
    );
  });

  it('returns 404 when the address is outside the book', async () => {
    repo.findOneBy.mockResolvedValue(null);
    await expect(service.update(userId, 8, { label: 'Công ty' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.remove(userId, 8)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findOneBy).toHaveBeenCalledWith({ customerId, id: 8 });
  });

  it('rejects address 21 in the book API', async () => {
    repo.countBy.mockResolvedValue(20);
    await expect(service.create(userId, input)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('snapshots an owned saved address for the order', async () => {
    repo.findOneBy.mockResolvedValue(address(3));
    await expect(
      service.resolveOrderAddress(manager, customerId, undefined, 3),
    ).resolves.toMatchObject({ ...manual, addressId: 91 });
    expect(repo.findOneBy).toHaveBeenCalledWith({ customerId, id: 3 });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects a saved address of another customer without writing a snapshot', async () => {
    repo.findOneBy.mockResolvedValue(null);
    await expect(
      service.resolveOrderAddress(manager, customerId, undefined, 8),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(snapshots.save).not.toHaveBeenCalled();
  });

  it('adds a new manual address to the book once and always snapshots it', async () => {
    repo.findBy.mockResolvedValueOnce([]).mockResolvedValueOnce([address(3, true)]);
    await service.resolveOrderAddress(manager, customerId, manual);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ customerId, isDefault: true }),
    );
    await service.resolveOrderAddress(manager, customerId, {
      ...manual,
      street: ' 12 NGUYỄN HUỆ ',
    });
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(snapshots.save).toHaveBeenCalledTimes(2);
  });

  it('keeps a different recipient at the same location as a separate book entry', async () => {
    repo.findBy.mockResolvedValueOnce([address(3, true)]);
    await service.resolveOrderAddress(manager, customerId, { ...manual, full_name: 'Trần Bình' });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: 'Trần Bình', isDefault: false }),
    );
  });

  it('uses a manual address for the order without saving it when the book is full', async () => {
    repo.findBy.mockResolvedValueOnce(Array.from({ length: 20 }, (_, i) => address(i + 100)));
    await expect(
      service.resolveOrderAddress(manager, customerId, { ...manual, street: '99 Lê Lợi' }),
    ).resolves.toMatchObject({ street: '99 Lê Lợi' });
    expect(repo.save).not.toHaveBeenCalled();
  });
});

describe('Customer address DTOs', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  const create = { type: 'body', metatype: CreateCustomerAddressDto } as const;
  const update = { type: 'body', metatype: UpdateCustomerAddressDto } as const;

  it('validates required fields, a VN phone number and patch nullability', async () => {
    await expect(pipe.transform({ ...input, label: ' Nhà riêng ' }, create)).resolves.toMatchObject(
      { label: 'Nhà riêng' },
    );
    await expect(pipe.transform({ ...input, phoneNumber: 'abc' }, create)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(pipe.transform({ label: null }, update)).resolves.toMatchObject({ label: null });
    await expect(pipe.transform({ city: null }, update)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
