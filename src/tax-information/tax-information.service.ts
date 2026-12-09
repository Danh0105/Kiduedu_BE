import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { CustomersService } from 'src/customers/customers.service';
import { Customer } from 'src/customers/entities/customer.entity';
import type {
  CreateTaxInformationDto,
  OrderInvoiceDto,
  UpdateTaxInformationDto,
} from './dto/tax-information.dto';
import { TaxInformation, type InvoiceBuyerType } from './entities/tax-information.entity';
import { normalizeTaxCode } from './tax-code';

const MAX_ENTRIES = 20;
const ORDER = { isDefault: 'DESC', createdAt: 'DESC', id: 'DESC' } as const;

/** Bản chụp thông tin xuất hoá đơn lưu trên đơn (orders.invoice_*). */
export interface InvoiceSnapshot {
  taxInformationId: number | null;
  invoiceBuyerType: InvoiceBuyerType;
  invoiceName: string;
  invoiceTaxCode: string | null;
  invoiceAddress: string | null;
  invoiceEmail: string | null;
  invoiceBuyerName: string | null;
}

const clean = (value?: string | null) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || null;
};

@Injectable()
export class TaxInformationService {
  constructor(
    private readonly db: DataSource,
    private readonly customers: CustomersService,
  ) {}

  /* ===== theo tài khoản khách (/me) ===== */

  async customerIdOfUser(userId: number) {
    return (await this.customers.forUser(this.db.manager, userId)).id;
  }

  /* ===== theo hồ sơ khách (admin / sale / me) ===== */

  list(customerId: number) {
    return this.db.getRepository(TaxInformation).find({ where: { customerId }, order: ORDER });
  }

  create(customerId: number, dto: CreateTaxInformationDto, actorId: number | null) {
    return this.db.transaction((m) => this.createIn(m, customerId, dto, actorId));
  }

  /** Thêm thông tin xuất hoá đơn trong transaction có sẵn (vd. sale nhập khách doanh nghiệp). */
  async createIn(
    m: EntityManager,
    customerId: number,
    dto: CreateTaxInformationDto,
    actorId: number | null,
  ) {
    const repo = await this.lockBook(m, customerId);
    const size = await repo.countBy({ customerId });
    if (size >= MAX_ENTRIES) {
      throw new BadRequestException('Chỉ lưu được tối đa 20 thông tin xuất hoá đơn');
    }
    const values = this.validated(dto);
    if (values.taxCode && (await repo.existsBy({ customerId, taxCode: values.taxCode }))) {
      throw new BadRequestException('Mã số thuế này đã có trong thông tin xuất hoá đơn của khách');
    }
    if (size > 0 && dto.isDefault) await this.clearDefault(repo, customerId, actorId);
    return repo.save(
      repo.create({
        ...values,
        customerId,
        isDefault: size === 0 || dto.isDefault === true,
        createdBy: actorId,
        updatedBy: actorId,
      }),
    );
  }

  update(customerId: number, id: number, dto: UpdateTaxInformationDto, actorId: number | null) {
    return this.inBook(customerId, async (repo) => {
      const entry = await this.requireOwned(repo, customerId, id);
      if ('taxCode' in dto || 'buyerType' in dto) {
        throw new BadRequestException(
          'Không sửa được mã số thuế; hãy thêm thông tin xuất hoá đơn mới',
        );
      }
      if (dto.isDefault && !entry.isDefault) {
        await this.clearDefault(repo, customerId, actorId);
        entry.isDefault = true;
      }
      if (dto.name !== undefined) {
        const name = clean(dto.name);
        if (!name) throw new BadRequestException('Vui lòng nhập tên công ty / người mua');
        entry.name = name;
      }
      if (dto.address !== undefined) {
        const address = clean(dto.address);
        if (!address) throw new BadRequestException('Vui lòng nhập địa chỉ xuất hoá đơn');
        entry.address = address;
      }
      if (dto.email !== undefined) entry.email = clean(dto.email)?.toLowerCase() ?? null;
      if (dto.buyerName !== undefined) entry.buyerName = clean(dto.buyerName);
      entry.updatedBy = actorId;
      return repo.save(entry);
    });
  }

  remove(customerId: number, id: number, actorId: number | null) {
    return this.inBook(customerId, async (repo) => {
      const entry = await this.requireOwned(repo, customerId, id);
      await repo.remove(entry);
      if (entry.isDefault) {
        const newest = await repo.findOne({
          where: { customerId },
          order: { createdAt: 'DESC', id: 'DESC' },
        });
        if (newest)
          await repo.update({ id: newest.id, customerId }, { isDefault: true, updatedBy: actorId });
      }
    });
  }

  setDefault(customerId: number, id: number, actorId: number | null) {
    return this.update(customerId, id, { isDefault: true }, actorId);
  }

  /** Sale chỉ thao tác trên khách mình giới thiệu (customer_sale). */
  async assertSaleOwnsCustomer(saleId: number, customerId: number) {
    const [row] = await this.db.query<{ ok: boolean }[]>(
      'SELECT true AS ok FROM customer_sale WHERE customer_id = $1 AND sale_id = $2',
      [customerId, saleId],
    );
    if (!row) throw new ForbiddenException('Khách này không thuộc danh sách khách của bạn');
  }

  /**
   * Thông tin xuất hoá đơn cho một đơn (trong transaction checkout):
   * - taxInformationId: bản có sẵn của chính khách;
   * - nhập mới: lưu / cập nhật vào thông tin xuất hoá đơn của khách (theo MST), rồi chụp lên đơn.
   * allowMissingAddress: luồng FE cũ (companyName + taxId, chưa có ô địa chỉ hoá đơn).
   */
  async resolveForOrder(
    m: EntityManager,
    customerId: number,
    invoice: OrderInvoiceDto | undefined,
    actorId: number | null,
    allowMissingAddress = false,
  ): Promise<InvoiceSnapshot | null> {
    if (!invoice) return null;
    const repo = await this.lockBook(m, customerId);

    let entry: TaxInformation | null;
    if (invoice.taxInformationId !== undefined) {
      entry = await this.findOwned(repo, customerId, invoice.taxInformationId);
      if (!entry) throw new BadRequestException('Thông tin xuất hoá đơn không hợp lệ');
    } else {
      const values = this.validated(invoice, allowMissingAddress);
      entry = values.taxCode ? await repo.findOneBy({ customerId, taxCode: values.taxCode }) : null;
      if (entry) {
        // Công ty đổi tên / địa chỉ: cập nhật theo lần đặt mới nhất (MST giữ nguyên).
        entry.name = values.name;
        entry.address = values.address ?? entry.address;
        entry.email = values.email ?? entry.email;
        entry.buyerName = values.buyerName ?? entry.buyerName;
        entry.updatedBy = actorId;
        entry = await repo.save(entry);
      } else {
        const size = await repo.countBy({ customerId });
        if (size < MAX_ENTRIES) {
          entry = await repo.save(
            repo.create({
              ...values,
              customerId,
              isDefault: size === 0,
              createdBy: actorId,
              updatedBy: actorId,
            }),
          );
        } else {
          return { taxInformationId: null, ...snapshotOf(values) };
        }
      }
    }
    return { taxInformationId: entry.id, ...snapshotOf(entry) };
  }

  /* ===== nội bộ ===== */

  private validated(dto: Partial<CreateTaxInformationDto>, allowMissingAddress = false) {
    const buyerType: InvoiceBuyerType = dto.buyerType === 'individual' ? 'individual' : 'company';
    const name = clean(dto.name);
    if (!name) throw new BadRequestException('Vui lòng nhập tên công ty / người mua trên hoá đơn');
    const rawTax = clean(dto.taxCode);
    const taxCode = rawTax ? normalizeTaxCode(rawTax) : null;
    if (rawTax && !taxCode) {
      throw new BadRequestException(
        'Mã số thuế phải có 10 số, 13 số (chi nhánh) hoặc 12 số (CCCD)',
      );
    }
    if (buyerType === 'company' && !taxCode)
      throw new BadRequestException('Vui lòng nhập mã số thuế công ty');
    const address = clean(dto.address);
    if (!address && !allowMissingAddress)
      throw new BadRequestException('Vui lòng nhập địa chỉ xuất hoá đơn');
    return {
      buyerType,
      name,
      taxCode,
      address,
      email: clean(dto.email)?.toLowerCase() ?? null,
      buyerName: clean(dto.buyerName),
    };
  }

  private inBook<T>(customerId: number, run: (repo: Repository<TaxInformation>) => Promise<T>) {
    return this.db.transaction(async (m) => run(await this.lockBook(m, customerId)));
  }

  private async lockBook(m: EntityManager, customerId: number) {
    const customer = await m.getRepository(Customer).findOne({
      select: { id: true },
      where: { id: customerId },
      lock: { mode: 'pessimistic_write' },
      loadEagerRelations: false,
    });
    if (!customer) throw new NotFoundException('Khách hàng không tồn tại');
    return m.getRepository(TaxInformation);
  }

  private clearDefault(
    repo: Repository<TaxInformation>,
    customerId: number,
    actorId: number | null,
  ) {
    return repo.update({ customerId, isDefault: true }, { isDefault: false, updatedBy: actorId });
  }

  private findOwned(repo: Repository<TaxInformation>, customerId: number, id: number) {
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return null;
    return repo.findOneBy({ customerId, id });
  }

  private async requireOwned(repo: Repository<TaxInformation>, customerId: number, id: number) {
    const entry = await this.findOwned(repo, customerId, id);
    if (!entry) throw new NotFoundException('Thông tin xuất hoá đơn không tồn tại');
    return entry;
  }
}

function snapshotOf(v: {
  buyerType: InvoiceBuyerType;
  name: string;
  taxCode: string | null;
  address: string | null;
  email: string | null;
  buyerName: string | null;
}): Omit<InvoiceSnapshot, 'taxInformationId'> {
  return {
    invoiceBuyerType: v.buyerType,
    invoiceName: v.name,
    invoiceTaxCode: v.taxCode,
    invoiceAddress: v.address,
    invoiceEmail: v.email,
    invoiceBuyerName: v.buyerName,
  };
}
