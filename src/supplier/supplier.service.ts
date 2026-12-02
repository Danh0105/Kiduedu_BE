import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser, actorId, isStoreOwner } from 'src/common/auth/ownership';
import { Supplier } from './supplier.entity';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';

/**
 * Nhà cung cấp theo cửa hàng:
 * - Chủ cửa hàng (role STORE) chỉ thấy / sửa / xoá nhà cung cấp mình tạo (created_by = mình).
 * - Admin / staff thấy tất cả (lọc được theo createdBy; 'none' = của Kidoedu, created_by NULL).
 * - Email không trùng trong phạm vi một chủ sở hữu.
 */
@Injectable()
export class SupplierService {
  constructor(
    @InjectRepository(Supplier)
    private readonly supplierRepository: Repository<Supplier>,
  ) {}

  /** Chủ sở hữu bản ghi mới / phạm vi xem: STORE → user id; còn lại → null (không giới hạn). */
  private storeScope(user?: AuthUser | null): number | null {
    if (!isStoreOwner(user)) return null;
    return actorId(user) ?? -1;
  }

  private normalize<T extends Partial<CreateSupplierDto>>(dto: T): T {
    const out = { ...dto };
    for (const k of ['supplierName', 'phone', 'email', 'address', 'note'] as const) {
      if (typeof out[k] === 'string')
        (out as Record<string, unknown>)[k] = (out[k] as string).trim() || null;
    }
    if (out.email) out.email = out.email.toLowerCase();
    return out;
  }

  private async assertEmailFree(
    email: string | null | undefined,
    owner: number | null,
    exceptId?: number,
  ) {
    if (!email) return;
    const qb = this.supplierRepository
      .createQueryBuilder('s')
      .where('LOWER(s.email) = :email', { email: email.toLowerCase() });
    if (owner == null) qb.andWhere('s.createdBy IS NULL');
    else qb.andWhere('s.createdBy = :owner', { owner });
    if (exceptId) qb.andWhere('s.supplierId <> :id', { id: exceptId });
    if (await qb.getExists()) throw new BadRequestException('Email nhà cung cấp đã tồn tại');
  }

  async create(dto: CreateSupplierDto, user?: AuthUser) {
    const data = this.normalize(dto);
    if (!data.supplierName) throw new BadRequestException('Nhập tên nhà cung cấp');
    const me = actorId(user);
    const owner = isStoreOwner(user) ? (me ?? -1) : me;
    await this.assertEmailFree(data.email, owner);
    const supplier = this.supplierRepository.create({ ...data, createdBy: owner, updatedBy: me });
    return this.supplierRepository.save(supplier);
  }

  async findAll(
    query: { keyword?: string; page?: number; limit?: number; createdBy?: string } = {},
    user?: AuthUser,
  ) {
    const page = Math.max(Number(query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 200);
    const qb = this.supplierRepository
      .createQueryBuilder('s')
      .leftJoin('users', 'u', 'u.user_id = s.created_by')
      .addSelect(['u.username AS owner_username', 'u.email AS owner_email'])
      .orderBy('s.createdAt', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit);

    const scope = this.storeScope(user);
    if (scope != null) qb.andWhere('s.createdBy = :scope', { scope });
    else if (query.createdBy === 'none') qb.andWhere('s.createdBy IS NULL');
    else if (Number(query.createdBy) > 0)
      qb.andWhere('s.createdBy = :cb', { cb: Number(query.createdBy) });

    const kw = String(query.keyword ?? '').trim();
    if (kw) {
      qb.andWhere('(s.supplierName ILIKE :kw OR s.phone ILIKE :kw OR s.email ILIKE :kw)', {
        kw: `%${kw.replace(/[\\%_]/g, (c) => '\\' + c)}%`,
      });
    }
    const total = await qb.clone().offset(undefined).limit(undefined).orderBy().getCount();
    const { entities, raw } = await qb.getRawAndEntities();
    const owners = new Map<number, string | null>(
      raw.map((r: Record<string, unknown>) => [
        Number(r.s_supplier_id),
        (r.owner_username as string) ?? (r.owner_email as string) ?? null,
      ]),
    );
    const data = entities.map((s) => ({
      ...s,
      ownerName: s.createdBy == null ? null : (owners.get(s.supplierId) ?? null),
    }));
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findOne(id: number, user?: AuthUser) {
    const supplier = await this.supplierRepository.findOne({ where: { supplierId: id } });
    const scope = this.storeScope(user);
    // Cửa hàng không thấy nhà cung cấp của người khác → coi như không tồn tại.
    if (!supplier || (scope != null && supplier.createdBy !== scope)) {
      throw new NotFoundException('Không tìm thấy nhà cung cấp');
    }
    return supplier;
  }

  async update(id: number, dto: UpdateSupplierDto, user?: AuthUser) {
    const supplier = await this.findOne(id, user);
    const data = this.normalize(dto);
    if ('supplierName' in dto && !data.supplierName)
      throw new BadRequestException('Nhập tên nhà cung cấp');
    if (data.email && data.email !== supplier.email?.toLowerCase()) {
      await this.assertEmailFree(data.email, supplier.createdBy, id);
    }
    Object.assign(supplier, data, { updatedBy: actorId(user) });
    return this.supplierRepository.save(supplier);
  }

  async remove(id: number, user?: AuthUser) {
    const supplier = await this.findOne(id, user);
    const [{ n }] = await this.supplierRepository.query(
      'SELECT count(*)::int AS n FROM inventory_receipts WHERE supplier_id = $1',
      [id],
    );
    if (n > 0) {
      throw new ConflictException(`Nhà cung cấp đã có ${n} phiếu nhập, không xoá được`);
    }
    await this.supplierRepository.remove(supplier);
    return { message: 'Đã xoá nhà cung cấp' };
  }
}
