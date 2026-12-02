import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { Repository } from 'typeorm';
import type { AddressDto } from 'src/users/dto/create-user.dto';
import { Address } from 'src/users/entities/address.entity';
import { User } from 'src/users/entities/user.entity';
import type {
  CreateCustomerAddressDto,
  UpdateCustomerAddressDto,
} from './dto/customer-address.dto';
import { CustomerAddress } from './entities/customer-address.entity';

const MAX_ADDRESSES = 20;
const NEWEST_FIRST = { createdAt: 'DESC', id: 'DESC' } as const;
const LOCATION_FIELDS = ['street', 'ward', 'district', 'city'] as const;
const SNAPSHOT_FIELDS = ['full_name', 'phone_number', ...LOCATION_FIELDS] as const;

function normalize(value: string) {
  return value.trim().toLowerCase();
}

@Injectable()
export class CustomerAddressService {
  constructor(private readonly db: DataSource) {}

  list(userId: number) {
    return this.db.getRepository(CustomerAddress).find({
      where: { userId },
      order: { isDefault: 'DESC', ...NEWEST_FIRST },
    });
  }

  create(userId: number, dto: CreateCustomerAddressDto) {
    return this.db.transaction(async (manager) => {
      const repo = await this.lockBook(manager, userId);
      return this.insert(repo, userId, dto);
    });
  }

  update(userId: number, id: number, dto: UpdateCustomerAddressDto) {
    return this.db.transaction(async (manager) => {
      const repo = await this.lockBook(manager, userId);
      const address = await this.requireOwned(repo, userId, id);
      const { isDefault, ...changes } = dto;
      if (isDefault && !address.isDefault) {
        await this.clearDefault(repo, userId);
        address.isDefault = true;
      }
      return repo.save(repo.merge(address, changes, { updatedBy: userId }));
    });
  }

  remove(userId: number, id: number) {
    return this.db.transaction(async (manager) => {
      const repo = await this.lockBook(manager, userId);
      const address = await this.requireOwned(repo, userId, id);
      await repo.remove(address);

      if (address.isDefault) {
        const newest = await repo.findOne({ where: { userId }, order: NEWEST_FIRST });
        if (newest)
          await repo.update({ id: newest.id, userId }, { isDefault: true, updatedBy: userId });
      }
    });
  }

  setDefault(userId: number, id: number) {
    return this.update(userId, id, { isDefault: true });
  }

  async resolveOrderAddress(
    manager: EntityManager,
    userId: number | undefined,
    customerId: number | undefined,
    manual?: AddressDto,
    customerAddressId?: number,
  ): Promise<Address | null> {
    let snapshot = manual;

    if (customerAddressId !== undefined) {
      if (customerId === undefined || customerId !== userId) {
        throw new BadRequestException('Địa chỉ giao hàng không hợp lệ');
      }
      const address = await this.findOwned(
        await this.lockBook(manager, customerId),
        customerId,
        customerAddressId,
      );
      if (!address) throw new BadRequestException('Địa chỉ giao hàng không hợp lệ');
      snapshot = {
        full_name: address.fullName,
        phone_number: address.phoneNumber,
        street: address.street,
        ward: address.ward,
        district: address.district,
        city: address.city,
      };
    } else if (manual && customerId !== undefined && customerId === userId) {
      const repo = await this.lockBook(manager, customerId);
      const addresses = await repo.findBy({ userId: customerId });
      const exists = addresses.some((address) =>
        LOCATION_FIELDS.every((field) => normalize(address[field]) === normalize(manual[field])),
      );
      if (!exists) {
        await this.insert(
          repo,
          customerId,
          {
            fullName: manual.full_name,
            phoneNumber: manual.phone_number,
            street: manual.street,
            ward: manual.ward,
            district: manual.district,
            city: manual.city,
          },
          addresses.length,
        );
      }
    }

    if (!snapshot) return null;

    const repo = manager.getRepository(Address);
    const existing = userId === undefined ? [] : await repo.findBy({ user: { user_id: userId } });
    const match = existing.find((address) =>
      SNAPSHOT_FIELDS.every((field) => normalize(address[field]) === normalize(snapshot[field])),
    );

    return (
      match ??
      repo.save(
        repo.create({
          full_name: snapshot.full_name,
          phone_number: snapshot.phone_number,
          street: snapshot.street,
          ward: snapshot.ward,
          district: snapshot.district,
          city: snapshot.city,
          is_default: snapshot.is_default,
          user: userId === undefined ? undefined : { user_id: userId },
        }),
      )
    );
  }

  private async lockBook(manager: EntityManager, userId: number) {
    // Lock the parent row so even an empty book has a lock shared by all write paths.
    const user = await manager.getRepository(User).findOne({
      loadEagerRelations: false,
      select: { user_id: true },
      where: { user_id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw new NotFoundException('Khách hàng không tồn tại');
    return manager.getRepository(CustomerAddress);
  }

  private async insert(
    repo: Repository<CustomerAddress>,
    userId: number,
    dto: CreateCustomerAddressDto,
    count?: number,
  ) {
    const size = count ?? (await repo.countBy({ userId }));
    if (size >= MAX_ADDRESSES) {
      throw new BadRequestException('Sổ địa chỉ chỉ cho phép tối đa 20 địa chỉ');
    }

    if (size > 0 && dto.isDefault) await this.clearDefault(repo, userId);

    return repo.save(
      repo.create({
        ...dto,
        label: dto.label ?? null,
        userId,
        isDefault: size === 0 || dto.isDefault === true,
        createdBy: userId,
        updatedBy: userId,
      }),
    );
  }

  private clearDefault(repo: Repository<CustomerAddress>, userId: number) {
    return repo.update({ userId, isDefault: true }, { isDefault: false, updatedBy: userId });
  }

  private findOwned(repo: Repository<CustomerAddress>, userId: number, id: number) {
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return null;
    return repo.findOneBy({ userId, id });
  }

  private async requireOwned(repo: Repository<CustomerAddress>, userId: number, id: number) {
    const address = await this.findOwned(repo, userId, id);
    if (!address) throw new NotFoundException('Địa chỉ không tồn tại');
    return address;
  }
}
