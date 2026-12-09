import { In, Not, QueryFailedError, Raw } from 'typeorm';
import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { User } from './entities/user.entity';
import { CustomersService } from 'src/customers/customers.service';
import { Customer } from 'src/customers/entities/customer.entity';
import { CheckoutService } from 'src/orders/checkout.service';
import type { CheckoutDto } from 'src/orders/dto/checkout.dto';
import * as bcrypt from 'bcryptjs';
import { UserPermission } from './entities/user-permission.entity';
import { Role } from 'src/role/entities/role.entity';
import { CreateUserAdminDto } from './dto/create-user-admin';
import { Permission } from '../permission/entities/permission.entity';
/* ================= Helpers ================= */

function slugifyUsername(s: string) {
  return (s || 'user')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40);
}

/** Chuỗi đăng nhập có "@" được hiểu là email, còn lại là tên đăng nhập. */
export const isEmailLogin = (login: string) => login.includes('@');

async function generateUniqueUsername(mgr: EntityManager, desiredRaw: string): Promise<string> {
  const desired = slugifyUsername(desiredRaw) || 'user';
  let candidate = desired;
  let n = 0;
  const repo = mgr.getRepository(User);

  while (true) {
    const exists = await repo
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:candidate)', { candidate })
      .getExists();
    if (!exists) return candidate;
    n += 1;
    candidate = `${desired}-${n}`.slice(0, 50);
  }
}

/* ================= SERVICE ================= */

@Injectable()
export class UsersService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Role) private readonly roleRepository: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepo: Repository<Permission>,
    @InjectRepository(UserPermission)
    private readonly userPermissionRepo: Repository<UserPermission>,
    private readonly customers: CustomersService,
    private readonly checkout: CheckoutService,
  ) {}

  /* ================= Core ================= */

  /** Tìm user để đăng nhập: có "@" → theo email, không thì theo username (không phân biệt hoa thường). */
  async findByLogin(login: string): Promise<User | null> {
    const value = login.trim().toLowerCase();
    if (!value) return null;
    const column = isEmailLogin(value) ? 'user.email' : 'user.username';
    return this.usersRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('role.permissions', 'permissions')
      .addSelect(['user.password_hash', 'user.phoneNumber'])
      .where(`LOWER(${column}) = :value`, { value })
      .getOne();
  }

  private customerPhoneQuery(phone: string) {
    return this.usersRepository
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.role', 'role', 'role.name = :roleName', { roleName: 'CUSTOMER' })
      .where('user.phoneNumber = :phone', { phone });
  }

  async findCustomerPhoneProfile(phone: string) {
    return this.customerPhoneQuery(phone)
      .leftJoin(Customer, 'customer', 'customer.user_id = user.user_id')
      .select('user.user_id', 'userId')
      .addSelect('customer.full_name', 'fullName')
      .getRawOne<{ userId: number; fullName: string | null }>();
  }

  async findByCustomerPhone(phone: string): Promise<User | null> {
    return this.customerPhoneQuery(phone)
      .leftJoinAndSelect('role.permissions', 'permissions')
      .addSelect('user.password_hash')
      .getOne();
  }

  private async assertPhoneRegistrationAvailable(phone: string, email: string) {
    if (await this.usersRepository.existsBy({ phoneNumber: phone })) {
      throw new ConflictException('Số điện thoại đã có tài khoản');
    }
    if (
      await this.usersRepository.existsBy({
        email: Raw((column) => `LOWER(${column}) = :email`, { email }),
      })
    ) {
      throw new ConflictException('Email đã có tài khoản, vui lòng đăng nhập bằng email');
    }
  }

  async createPhoneCustomer(data: {
    phone: string;
    fullName: string;
    password: string;
    email?: string;
  }) {
    const { phone, fullName, password } = data;
    const email = data.email?.trim().toLowerCase() ?? `phone_${phone}@noemail.local`;
    if (bcrypt.truncates(password)) {
      throw new BadRequestException('Mật khẩu tối đa 72 byte');
    }

    await this.assertPhoneRegistrationAvailable(phone, email);
    const passwordHash = await bcrypt.hash(password, 10);

    // A concurrent signup can claim the same username after generateUniqueUsername checks it.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await this.dataSource.transaction(async (mgr) => {
          const role = await mgr.findOne(Role, {
            where: { name: 'CUSTOMER' },
            relations: { permissions: true },
          });
          if (!role) throw new InternalServerErrorException('Chưa cấu hình vai trò khách hàng');

          const username = await generateUniqueUsername(mgr, fullName);
          const user = await mgr.save(
            mgr.create(User, {
              username,
              email,
              phoneNumber: phone,
              password_hash: passwordHash,
              role,
              emailVerified: false,
            }),
          );
          // Gộp với hồ sơ đã mua hàng bằng SĐT này (nếu có), không thì tạo hồ sơ mới.
          await this.customers.attachAccount(mgr, {
            userId: user.user_id,
            phone,
            fullName,
            email: data.email,
          });
          return { user_id: user.user_id, email: user.email, role };
        });
      } catch (error) {
        if (!(error instanceof QueryFailedError)) throw error;
        const pgError = error.driverError as Error & { code?: string; constraint?: string };
        if (pgError.code !== '23505') throw error;

        // Recheck after rollback so a conflicting row committed by another request is visible.
        await this.assertPhoneRegistrationAvailable(phone, email);
        if (pgError.constraint !== 'users_username_lower_key') throw error;
      }
    }

    throw new ConflictException('Không tạo được tên đăng nhập duy nhất, vui lòng thử lại');
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { email },
      relations: {
        role: {
          permissions: true,
        },
      },
    });
  }

  /**
   * Đặt hàng qua các endpoint cũ (/users/register*, /auth/register). Không tạo tài khoản: khách được
   * lưu ở bảng customers (xem CheckoutService).
   */
  createUser(data: CheckoutDto, customerUserId?: number, options?: { allowCustomPrice?: boolean }) {
    return this.checkout.checkout(data, customerUserId, options);
  }

  /* ========= VERIFY EMAIL API ========= */

  /* async verifyEmail(token: string) {
    const user = await this.usersRepository.findOne({
      where: { verifyToken: token },
    });

    if (!user) {
      throw new BadRequestException('Token không hợp lệ hoặc đã hết hạn');
    }

    user.emailVerified = true;
    user.verifyToken = null;

    await this.usersRepository.save(user);
    return { success: true };

  } */
  async findAllPaginated(page = 1, limit = 10, keyword?: string) {
    const qb = this.usersRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .select([
        'user.user_id',
        'user.username',
        'user.email',
        'user.emailVerified',
        'user.createdAt',
        'role.id',
        'role.name',
      ])
      .where('user.user_id != :excludedId', { excludedId: 1 })
      .andWhere('role.name != :customerRole', { customerRole: 'CUSTOMER' })
      .orderBy('user.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (keyword) {
      qb.andWhere('(user.username LIKE :keyword OR user.email LIKE :keyword)', {
        keyword: `%${keyword}%`,
      });
    }

    const [data, total] = await qb.getManyAndCount();

    return {
      data,
      total,
      page,
      limit,
    };
  }

  async createAdmin(dto: CreateUserAdminDto) {
    const role = await this.roleRepository.findOne({
      where: { id: dto.id },
    });

    if (!role) {
      throw new BadRequestException('Vai trò không tồn tại');
    }

    const username = String(dto.name ?? '').trim();
    if (!username || isEmailLogin(username))
      throw new BadRequestException('Tên đăng nhập không hợp lệ (không được chứa @)');
    const taken = await this.usersRepository
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:username)', { username })
      .getExists();
    if (taken) throw new BadRequestException('Tên đăng nhập đã tồn tại');

    const user = this.usersRepository.create({
      username,
      email: dto.email,
      password_hash: await bcrypt.hash(dto.password, 10),
      role: { id: role.id },
    });

    const { password_hash, ...safeUser } = await this.usersRepository.save(user);
    return safeUser;
  }
  async deleteUserByAdmin(userId: number, adminId: number) {
    if (userId === adminId) {
      throw new ForbiddenException('Không thể tự xóa chính mình');
    }

    const user = await this.usersRepository.findOne({
      where: { user_id: userId },
      relations: { role: true },
    });

    if (!user) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    // 🔒 (Tuỳ chọn) Chỉ cho xóa ADMIN & STAFF
    if (![1, 2].includes(user.role.id)) {
      throw new BadRequestException('Không được phép xóa tài khoản USER');
    }

    await this.usersRepository.remove(user);

    return {
      message: 'Xóa tài khoản thành công',
      user_id: userId,
    };
  }
  async getEffectivePermissions(userId: number) {
    const user = await this.usersRepository.findOne({
      where: { user_id: userId },
      relations: { role: { permissions: true }, permissionOverrides: { permission: true } },
    });

    if (!user) throw new NotFoundException('User not found');

    const map = new Map<number, Permission>();

    // 1️⃣ Quyền từ role
    user.role?.permissions?.forEach((p) => {
      map.set(p.id, p);
    });

    // 2️⃣ Quyền cá nhân (override)
    user.permissionOverrides.forEach((op) => {
      if (op.granted) {
        map.set(op.permission.id, op.permission);
      } else {
        map.delete(op.permission.id);
      }
    });

    return Array.from(map.values());
  }
  async findUsersWithPermissions() {
    return this.usersRepository.find({
      relations: {
        role: {
          permissions: true,
        },
      },
      where: {
        user_id: Not(1),
        role: {
          name: Not('CUSTOMER'),
        },
      },
      order: {
        user_id: 'ASC',
      },
    });
  }

  async grantUserPermissions(userId: number, permissionIds: number[]) {
    const user = await this.usersRepository.findOneBy({ user_id: userId });
    if (!user) throw new NotFoundException('User not found');

    const permissions = await this.permissionRepo.findBy({
      id: In(permissionIds),
    });

    for (const p of permissions) {
      await this.userPermissionRepo.save({
        userId,
        permissionId: p.id,
        granted: true,
      });
    }

    return this.getEffectivePermissions(userId);
  }
  async revokeUserPermissions(userId: number, permissionIds: number[]) {
    const user = await this.usersRepository.findOneBy({ user_id: userId });
    if (!user) throw new NotFoundException('User not found');

    for (const pid of permissionIds) {
      await this.userPermissionRepo.save({
        userId,
        permissionId: pid,
        granted: false, // 🔥 override
      });
    }

    return this.getEffectivePermissions(userId);
  }
  async updateUserRole(userId: number, roleId: number) {
    const user = await this.usersRepository.findOne({
      where: { user_id: userId },
    });
    if (!user) throw new NotFoundException('User not found');

    const role = await this.roleRepository.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role not found');

    user.role = role;
    return this.usersRepository.save(user);
  }
  async findById(id: number) {
    const user = await this.usersRepository.findOne({
      where: { user_id: id },
      relations: { role: true, permissions: true }, // nếu bạn có quan hệ này
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    return user;
  }
}
