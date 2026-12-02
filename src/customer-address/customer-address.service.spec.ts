import { jest } from '@jest/globals';
import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { Address } from 'src/users/entities/address.entity';
import { User } from 'src/users/entities/user.entity';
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
  const address = (id: number, isDefault = false): CustomerAddress =>
    Object.assign(new CustomerAddress(), { ...input, userId, id, isDefault });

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
    findBy: jest.fn<() => Promise<Address[]>>(),
    create: jest.fn((value: Partial<Address>) => Object.assign(new Address(), value)),
    save: jest.fn(async (row: Address) => Object.assign(row, { addressId: 91 })),
  };
  const users = { findOne: jest.fn<() => Promise<{ user_id: number }>>() };
  const getRepository = (entity: unknown) => {
    if (entity === User) return users;
    if (entity === Address) return snapshots;
    return repo;
  };
  const manager = { getRepository } as unknown as EntityManager;
  const transaction = jest.fn((run: (mgr: EntityManager) => Promise<unknown>) => run(manager));
  const service = new CustomerAddressService({
    transaction,
    getRepository,
  } as unknown as DataSource);

  beforeEach(() => {
    jest.clearAllMocks();
    users.findOne.mockResolvedValue({ user_id: userId });
    snapshots.findBy.mockResolvedValue([]);
  });

  it('makes the first address default even when isDefault is false', async () => {
    repo.countBy.mockResolvedValue(0);
    await expect(service.create(userId, { ...input, isDefault: false })).resolves.toMatchObject({
      ...input,
      userId,
      label: null,
      isDefault: true,
      createdBy: userId,
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(users.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: userId },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('requests only the customer addresses with default first, then newest', async () => {
    await service.list(userId);
    expect(repo.find).toHaveBeenCalledWith({
      where: { userId },
      order: { isDefault: 'DESC', createdAt: 'DESC', id: 'DESC' },
    });
  });

  it('clears the old default before saving the new default in one transaction', async () => {
    repo.findOneBy.mockResolvedValue(address(7));
    await expect(service.setDefault(userId, 7)).resolves.toMatchObject({ id: 7, isDefault: true });
    expect(repo.update).toHaveBeenCalledWith(
      { userId, isDefault: true },
      { isDefault: false, updatedBy: userId },
    );
    expect(repo.update.mock.invocationCallOrder[0]).toBeLessThan(
      repo.save.mock.invocationCallOrder[0],
    );
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('promotes the newest remaining address after deleting the default', async () => {
    repo.findOneBy.mockResolvedValue(address(7, true));
    repo.findOne.mockResolvedValue(address(5));
    await service.remove(userId, 7);
    expect(repo.remove).toHaveBeenCalledWith(expect.objectContaining({ id: 7, userId }));
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { userId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    expect(repo.update).toHaveBeenCalledWith(
      { userId, id: 5 },
      { isDefault: true, updatedBy: userId },
    );
  });

  it('returns 404 for update, set-default and delete when the address is outside the book', async () => {
    repo.findOneBy.mockResolvedValue(null);
    await expect(service.update(userId, 8, { label: 'Công ty' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.setDefault(userId, 8)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(userId, 8)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findOneBy).toHaveBeenNthCalledWith(1, { userId, id: 8 });
    expect(repo.findOneBy).toHaveBeenNthCalledWith(2, { userId, id: 8 });
    expect(repo.findOneBy).toHaveBeenNthCalledWith(3, { userId, id: 8 });
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
  });

  it('rejects address 21 before changing the default', async () => {
    repo.countBy.mockResolvedValue(20);
    await expect(service.create(userId, { ...input, isDefault: true })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.countBy).toHaveBeenCalledWith({ userId });
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('uses an owned address as the order snapshot instead of the manual address', async () => {
    repo.findOneBy.mockResolvedValue(address(7));
    await expect(
      service.resolveOrderAddress(manager, userId, userId, { ...manual, ward: 'Other' }, 7),
    ).resolves.toMatchObject({ ...manual, addressId: 91 });
    expect(snapshots.findBy).toHaveBeenCalledWith({ user: { user_id: userId } });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects an unowned saved checkout address without writing a snapshot', async () => {
    repo.findOneBy.mockResolvedValue(null);
    await expect(
      service.resolveOrderAddress(manager, userId, userId, undefined, 8),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.resolveOrderAddress(manager, userId, undefined, undefined, 8),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.findOneBy).toHaveBeenCalledWith({ userId, id: 8 });
    expect(snapshots.save).not.toHaveBeenCalled();
  });

  it('adds a manual address once, and reuses the snapshot when the recipient matches', async () => {
    repo.findBy.mockResolvedValueOnce([]).mockResolvedValueOnce([address(7, true)]);
    await service.resolveOrderAddress(manager, userId, userId, manual);
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ userId, isDefault: true }));
    const saved = Object.assign(new Address(), manual, { addressId: 91 });
    snapshots.findBy.mockResolvedValueOnce([saved]);
    await expect(
      service.resolveOrderAddress(manager, userId, userId, {
        ...manual,
        street: '  12 NGUYỄN HUỆ ',
      }),
    ).resolves.toBe(saved);
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(snapshots.save).toHaveBeenCalledTimes(1);
  });

  it('keeps a guest address in the order snapshots only', async () => {
    await expect(
      service.resolveOrderAddress(manager, userId, undefined, manual),
    ).resolves.toMatchObject(manual);
    expect(users.findOne).not.toHaveBeenCalled();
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
    await expect(pipe.transform({ ...input, ward: ' ' }, create)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(pipe.transform({ label: null }, update)).resolves.toMatchObject({ label: null });
    await expect(pipe.transform({ city: null }, update)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
