import { jest } from '@jest/globals';
import * as bcrypt from 'bcryptjs';
import { QueryFailedError } from 'typeorm';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { Role } from '../role/entities/role.entity';
import { User } from './entities/user.entity';
import type { CustomersService } from 'src/customers/customers.service';
import { UsersService } from './users.service';

describe('UsersService phone accounts', () => {
  const phone = '0901234567';
  const data = { phone, fullName: 'Nguyễn Văn A', password: 'secret12' };
  const role = { id: 17, name: 'CUSTOMER', permissions: [] };
  const existsBy = jest.fn<Repository<User>['existsBy']>();
  const query = {
    innerJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getExists: jest.fn<() => Promise<boolean>>(),
    getOne: jest.fn(),
    getRawOne: jest.fn(),
  };
  const repo = { existsBy, createQueryBuilder: jest.fn(() => query) };
  const manager = {
    findOne: jest.fn(),
    getRepository: jest.fn(() => repo),
    create: jest.fn((_entity: unknown, input: object) => input),
    save: jest.fn(async (input: object) => ({ ...input, user_id: 33 })),
  };
  const attachAccount = jest.fn(async () => ({ id: 5 }));
  const transaction = jest.fn(async (run: (mgr: EntityManager) => Promise<unknown>) =>
    run(manager as unknown as EntityManager),
  );
  const service = new UsersService(
    { transaction } as unknown as DataSource,
    repo as unknown as Repository<User>,
    undefined as never,
    undefined as never,
    undefined as never,
    { attachAccount } as unknown as CustomersService,
    undefined as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    transaction
      .mockReset()
      .mockImplementation(async (run) => run(manager as unknown as EntityManager));
    existsBy.mockReset().mockResolvedValue(false);
    query.getExists.mockReset().mockResolvedValue(false);
    manager.findOne.mockReturnValue(role);
  });

  it('scopes phone lookups to CUSTOMER and selects the password only for login', async () => {
    await service.findCustomerPhoneProfile(phone);
    expect(query.innerJoinAndSelect).toHaveBeenCalledWith(
      'user.role',
      'role',
      'role.name = :roleName',
      { roleName: 'CUSTOMER' },
    );
    expect(query.where).toHaveBeenCalledWith('user.phoneNumber = :phone', { phone });
    expect(query.addSelect.mock.calls).toEqual([['customer.full_name', 'fullName']]);
    await service.findByCustomerPhone(phone);
    expect(query.innerJoinAndSelect).toHaveBeenCalledTimes(2);
    expect(query.addSelect).toHaveBeenLastCalledWith('user.password_hash');
  });

  it('creates the account and attaches the customer profile by phone in one transaction', async () => {
    query.getExists.mockResolvedValueOnce(true);
    await expect(service.createPhoneCustomer(data)).resolves.toEqual({
      user_id: 33,
      email: `phone_${phone}@noemail.local`,
      role,
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(Role, {
      where: { name: 'CUSTOMER' },
      relations: { permissions: true },
    });
    const [, user] = manager.create.mock.calls[0] as [unknown, User];
    expect(manager.create.mock.calls[0][0]).toBe(User);
    expect(user).toMatchObject({
      username: 'nguyen-van-a-1',
      phoneNumber: phone,
      role,
      emailVerified: false,
    });
    await expect(bcrypt.compare(data.password, user.password_hash)).resolves.toBe(true);
    expect(attachAccount).toHaveBeenCalledWith(manager, {
      userId: 33,
      phone,
      fullName: data.fullName,
      email: undefined,
    });
    expect(manager.save).toHaveBeenCalledTimes(1);
  });

  it('lowercases a supplied email before checking it and writing it', async () => {
    await expect(
      service.createPhoneCustomer({ ...data, email: ' CUSTOMER@Example.com ' }),
    ).resolves.toMatchObject({
      email: 'customer@example.com',
    });
    expect(existsBy).toHaveBeenLastCalledWith({
      email: expect.objectContaining({
        objectLiteralParameters: { email: 'customer@example.com' },
      }),
    });
  });

  it('returns 409 for an existing phone or email before attempting to write', async () => {
    existsBy.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(service.createPhoneCustomer(data)).rejects.toMatchObject({
      status: 409,
      message: 'Số điện thoại đã có tài khoản',
    });
    await expect(
      service.createPhoneCustomer({ ...data, email: 'customer@example.com' }),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Email đã có tài khoản, vui lòng đăng nhập bằng email',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['users_phone_number_key', [true], 'Số điện thoại đã có tài khoản'],
    ['users_email_key', [false, true], 'Email đã có tài khoản, vui lòng đăng nhập bằng email'],
  ] as const)(
    'maps a concurrent violation of %s to 409',
    async (constraint, conflicts, message) => {
      existsBy.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
      for (const conflict of conflicts) existsBy.mockResolvedValueOnce(conflict);
      transaction.mockRejectedValueOnce(uniqueViolation(constraint));
      await expect(service.createPhoneCustomer(data)).rejects.toMatchObject({
        status: 409,
        message,
      });
    },
  );

  it('retries username allocation in a fresh transaction after a concurrent collision', async () => {
    transaction.mockRejectedValueOnce(uniqueViolation('users_username_lower_key'));
    query.getExists.mockResolvedValueOnce(true);
    await expect(service.createPhoneCustomer(data)).resolves.toHaveProperty('user_id', 33);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(manager.create).toHaveBeenCalledWith(
      User,
      expect.objectContaining({ username: 'nguyen-van-a-1' }),
    );
  });
});

function uniqueViolation(constraint: string) {
  const error = Object.assign(new Error('duplicate key'), { code: '23505', constraint });
  return new QueryFailedError('INSERT INTO users', [], error);
}
