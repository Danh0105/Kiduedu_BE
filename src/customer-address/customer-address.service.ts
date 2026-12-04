import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { Repository } from 'typeorm';
import type { AddressDto } from 'src/orders/dto/checkout.dto';
import { Address } from 'src/users/entities/address.entity';
import { Customer } from 'src/customers/entities/customer.entity';
import { CustomersService } from 'src/customers/customers.service';
import type {
  CreateCustomerAddressDto,
  UpdateCustomerAddressDto,
} from './dto/customer-address.dto';
import { CustomerAddress } from './entities/customer-address.entity';

const MAX_ADDRESSES = 20;
const NEWEST_FIRST = { createdAt: 'DESC', id: 'DESC' } as const;
const BOOK_FIELDS = ['fullName', 'phoneNumber', 'street', 'ward', 'district', 'city'] as const;

function normalize(value: string | null | undefined) {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Sổ địa chỉ thuộc hồ sơ khách (customers). API /me/addresses nhận user_id từ JWT và tự tìm hồ sơ
 * của tài khoản; checkout dùng resolveOrderAddress với customer_id.
 */
@Injectable()
export class CustomerAddressService {
  constructor(
    private readonly db: DataSource,
    private readonly customers: CustomersService,
  ) {}

  async list(userId: number) {
    const customer = await this.customers.forUser(this.db.manager, userId);
    return this.db.getRepository(CustomerAddress).find({
      where: { customerId: customer.id },
      order: { isDefault: 'DESC', ...NEWEST_FIRST },
    });
  }

  create(userId: number, dto: CreateCustomerAddressDto) {
    return this.inBook(userId, async (repo, customerId) => {
      const size = await repo.countBy({ customerId });
      if (size >= MAX_ADDRESSES) {
        throw new BadRequestException('Sổ địa chỉ chỉ cho phép tối đa 20 địa chỉ');
      }
      return this.insert(repo, customerId, dto, size, userId);
    });
  }

  update(userId: number, id: number, dto: UpdateCustomerAddressDto) {
    return this.inBook(userId, async (repo, customerId) => {
      const address = await this.requireOwned(repo, customerId, id);
      const { isDefault, ...changes } = dto;
      if (isDefault && !address.isDefault) {
        await this.clearDefault(repo, customerId, userId);
        address.isDefault = true;
      }
      return repo.save(repo.merge(address, changes, { updatedBy: userId }));
    });
  }

  remove(userId: number, id: number) {
    return this.inBook(userId, async (repo, customerId) => {
      const address = await this.requireOwned(repo, customerId, id);
      await repo.remove(address);

      if (address.isDefault) {
        const newest = await repo.findOne({ where: { customerId }, order: NEWEST_FIRST });
        if (newest)
          await repo.update({ id: newest.id, customerId }, { isDefault: true, updatedBy: userId });
      }
    });
  }

  setDefault(userId: number, id: number) {
    return this.update(userId, id, { isDefault: true });
  }

  /**
   * Địa chỉ giao hàng cho một đơn của hồ sơ customerId:
   * - savedId: địa chỉ có sẵn trong sổ (phải thuộc hồ sơ này);
   * - manual: địa chỉ nhập tay, được thêm vào sổ nếu chưa có (sổ đầy thì chỉ dùng cho đơn).
   * Luôn tạo một bản chụp mới trong addresses để đơn không đổi khi sổ địa chỉ bị sửa.
   */
  async resolveOrderAddress(
    manager: EntityManager,
    customerId: number,
    manual?: AddressDto,
    savedId?: number,
  ): Promise<Address | null> {
    let snapshot: Omit<AddressDto, 'is_default'> | undefined = manual;
    const repo = await this.lockBook(manager, customerId);

    if (savedId !== undefined) {
      const address = await this.findOwned(repo, customerId, savedId);
      if (!address) throw new BadRequestException('Địa chỉ giao hàng không hợp lệ');
      snapshot = {
        full_name: address.fullName,
        phone_number: address.phoneNumber,
        street: address.street,
        ward: address.ward,
        district: address.district,
        city: address.city,
      };
    } else if (manual) {
      const book = await repo.findBy({ customerId });
      const candidate = {
        fullName: manual.full_name,
        phoneNumber: manual.phone_number,
        street: manual.street,
        ward: manual.ward,
        district: manual.district,
        city: manual.city,
      };
      const exists = book.some((address) =>
        BOOK_FIELDS.every((field) => normalize(address[field]) === normalize(candidate[field])),
      );
      if (!exists && book.length < MAX_ADDRESSES) {
        await this.insert(
          repo,
          customerId,
          { ...candidate, isDefault: manual.is_default === true },
          book.length,
        );
      }
    }

    if (!snapshot) return null;
    const snapshots = manager.getRepository(Address);
    return snapshots.save(
      snapshots.create({
        full_name: snapshot.full_name,
        phone_number: snapshot.phone_number,
        street: snapshot.street,
        ward: snapshot.ward,
        district: snapshot.district,
        city: snapshot.city,
        is_default: false,
      }),
    );
  }

  private inBook<T>(
    userId: number,
    run: (repo: Repository<CustomerAddress>, customerId: number) => Promise<T>,
  ) {
    return this.db.transaction(async (manager) => {
      const customer = await this.customers.forUser(manager, userId);
      return run(await this.lockBook(manager, customer.id), customer.id);
    });
  }

  private async lockBook(manager: EntityManager, customerId: number) {
    // Khoá hàng customers để mọi thao tác ghi sổ (kể cả sổ rỗng) tuần tự theo khách.
    const customer = await manager.getRepository(Customer).findOne({
      select: { id: true },
      where: { id: customerId },
      lock: { mode: 'pessimistic_write' },
      loadEagerRelations: false,
    });
    if (!customer) throw new NotFoundException('Khách hàng không tồn tại');
    return manager.getRepository(CustomerAddress);
  }

  private insert(
    repo: Repository<CustomerAddress>,
    customerId: number,
    dto: CreateCustomerAddressDto,
    size: number,
    actorId: number | null = null,
  ) {
    const save = async () => {
      if (size > 0 && dto.isDefault) await this.clearDefault(repo, customerId, actorId);
      return repo.save(
        repo.create({
          ...dto,
          label: dto.label ?? null,
          customerId,
          isDefault: size === 0 || dto.isDefault === true,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
    };
    return save();
  }

  private clearDefault(
    repo: Repository<CustomerAddress>,
    customerId: number,
    actorId: number | null,
  ) {
    return repo.update({ customerId, isDefault: true }, { isDefault: false, updatedBy: actorId });
  }

  private findOwned(repo: Repository<CustomerAddress>, customerId: number, id: number) {
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return null;
    return repo.findOneBy({ customerId, id });
  }

  private async requireOwned(repo: Repository<CustomerAddress>, customerId: number, id: number) {
    const address = await this.findOwned(repo, customerId, id);
    if (!address) throw new NotFoundException('Địa chỉ không tồn tại');
    return address;
  }
}
