import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import type { CustomerAddressService } from 'src/customer-address/customer-address.service';
import type { CustomersService } from 'src/customers/customers.service';
import type { TaxInformationService } from 'src/tax-information/tax-information.service';
import { Customer, CustomerType } from 'src/customers/entities/customer.entity';
import type { ShippingQuoteService } from 'src/shipping/shipping-quote.service';
import type { EmailQueueService } from 'src/email/email.queue.service';
import type { PaymentMethodsService } from 'src/payment-methods/payment-methods.service';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { Promotion } from 'src/promotions/entities/promotion.entity';
import { CheckoutService, currentSellPrice } from './checkout.service';
import { PaymentMethod } from './dto/checkout.dto';
import type { CheckoutDto } from './dto/checkout.dto';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';

const address = {
  full_name: 'Nguyễn An',
  phone_number: '+84 912 345 678',
  street: '12 Nguyễn Huệ',
  ward: 'Bến Nghé',
  district: 'Quận 1',
  city: 'TP HCM',
};

describe('CheckoutService', () => {
  const guest = Object.assign(new Customer(), {
    id: 5,
    userId: null,
    phone: '0912345678',
    email: null,
    fullName: 'Nguyễn An',
  });
  const variant = (id: number) =>
    Object.assign(new ProductVariant(), {
      productDetailId: id,
      productId: id * 10,
      deletedAt: null,
      product: { categoryId: 1 },
      prices: [
        { priceType: 'base', price: 100_000, startAt: new Date(0), endAt: null },
        { priceType: 'cost', price: 60_000, startAt: new Date(0), endAt: null },
      ],
    });

  const repos = {
    variants: { find: jest.fn(async () => [variant(1), variant(2)]) },
    orders: {
      create: jest.fn((v: Partial<Order>) => Object.assign(new Order(), v)),
      save: jest.fn(async (o: Order) => Object.assign(o, { id: 77 })),
    },
    items: {
      create: jest.fn((v: Partial<OrderItem>) => Object.assign(new OrderItem(), v)),
      save: jest.fn(async (rows: OrderItem[]) =>
        rows.map((r, i) => Object.assign(r, { id: i + 1 })),
      ),
    },
    customerRows: { findOneBy: jest.fn(async () => guest) },
    // Promotion + CustomerSale (khách không có sale giới thiệu).
    promotions: { findOne: jest.fn(), save: jest.fn(), findOneBy: jest.fn(async () => null) },
  };
  const manager = {
    query: jest.fn(async () => []),
    getRepository: (entity: unknown) =>
      entity === ProductVariant
        ? repos.variants
        : entity === Order
          ? repos.orders
          : entity === OrderItem
            ? repos.items
            : entity === Customer
              ? repos.customerRows
              : repos.promotions,
  } as unknown as EntityManager;

  const customers = {
    requirePhone: jest.fn((p: unknown) => {
      const s = String(p ?? '')
        .replace(/\s/g, '')
        .replace(/^\+84/, '0');
      if (!/^0\d{9}$/.test(s)) throw new BadRequestException('Số điện thoại không hợp lệ');
      return s;
    }),
    findOrCreateByPhone: jest.fn(async () => guest),
    findGuestByPhone: jest.fn(async () => guest),
    forUser: jest.fn(async () =>
      Object.assign(new Customer(), { id: 9, userId: 4, phone: '0900000000', email: 'a@b.c' }),
    ),
  };
  const shipping = {
    recipientName: 'Nguyễn An',
    recipientPhone: '+84 912 345 678',
    fullAddress: '12 Nguyễn Huệ, Bến Nghé, Quận 1, TP HCM',
    ward: 'Bến Nghé',
    district: 'Quận 1',
    city: 'TP HCM',
  };
  const addresses = { resolveOrderAddress: jest.fn(async () => shipping) };
  const taxInformation = {
    resolveForOrder: jest.fn(async (..._args: unknown[]): Promise<unknown> => null),
  };
  const emails = { addOrderSuccessNotifyJob: jest.fn(async () => undefined) };
  const shippingQuotes = { saveEstimate: jest.fn(async () => undefined) };
  const service = new CheckoutService(
    { transaction: (run: (m: EntityManager) => unknown) => run(manager) } as unknown as DataSource,
    customers as unknown as CustomersService,
    addresses as unknown as CustomerAddressService,
    { assertEnabled: jest.fn(async () => undefined) } as unknown as PaymentMethodsService,
    emails as unknown as EmailQueueService,
    taxInformation as unknown as TaxInformationService,
    shippingQuotes as unknown as ShippingQuoteService,
  );

  const dto = (extra: Partial<CheckoutDto> = {}): CheckoutDto => ({
    items: [
      { variantId: 1, quantity: 2 },
      { variantId: 2, quantity: 1 },
    ],
    paymentMethod: PaymentMethod.COD,
    address,
    ...extra,
  });

  beforeEach(() => jest.clearAllMocks());

  it('creates a guest customer by phone and always creates the order', async () => {
    const result = await service.checkout(
      dto({ email: 'guest_1@noemail.local', username: 'Nguyễn An' }),
    );

    expect(customers.findOrCreateByPhone).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ phone: '0912345678', fullName: 'Nguyễn An', source: 'guest' }),
    );
    expect(addresses.resolveOrderAddress).toHaveBeenCalledWith(manager, 5, address, undefined);
    expect(repos.orders.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: null,
        customerId: 5,
        ...shipping,
        invoiceName: null,
        subtotal: 300_000,
        discountAmount: 0,
        totalAmount: 300_000,
      }),
    );
    expect(result.order).toMatchObject({ id: 77, orderId: 77 });
    expect(result.items).toEqual([
      expect.objectContaining({
        id: 1,
        orderItemId: 1,
        pricePerUnit: 100_000,
        totalAmount: 200_000,
      }),
      expect.objectContaining({
        id: 2,
        orderItemId: 2,
        pricePerUnit: 100_000,
        totalAmount: 100_000,
      }),
    ]);
    expect(result.customer).toMatchObject({ id: 5, hasAccount: false });
    expect(emails.addOrderSuccessNotifyJob).not.toHaveBeenCalled();
  });

  it('uses the account customer when logged in', async () => {
    await service.checkout(dto({ customerAddressId: 3, address: undefined }), 4);
    expect(customers.forUser).toHaveBeenCalledWith(manager, 4);
    expect(addresses.resolveOrderAddress).toHaveBeenCalledWith(manager, 9, undefined, 3);
    expect(repos.orders.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 4, customerId: 9 }),
    );
    expect(emails.addOrderSuccessNotifyJob).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 77, user: { email: 'a@b.c' } }),
    );
  });

  it('lets a guest reuse a saved address only with the matching phone', async () => {
    await service.checkout(
      dto({ customerAddressId: 3, guestPhone: '0912345678', address: undefined }),
    );
    expect(customers.findGuestByPhone).toHaveBeenCalledWith(manager, '0912345678');
    expect(addresses.resolveOrderAddress).toHaveBeenCalledWith(manager, 5, undefined, 3);

    customers.findGuestByPhone.mockResolvedValueOnce(null as never);
    await expect(
      service.checkout(dto({ customerAddressId: 3, guestPhone: '0987654321', address: undefined })),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.checkout(dto({ customerAddressId: 3, address: undefined })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a guest order without a valid phone', async () => {
    await expect(
      service.checkout(dto({ address: { ...address, phone_number: 'abc' } })),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.checkout(dto({ address: undefined }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repos.orders.save).not.toHaveBeenCalled();
  });

  it('stores line discounts so line totals add up to the order total', async () => {
    repos.promotions.findOne.mockResolvedValueOnce(
      Object.assign(new Promotion(), {
        id: 8,
        type: 'PRODUCT_DETAIL',
        refId: 2,
        discountType: 'percentage',
        discountValue: 10,
        startDate: new Date(0),
        endDate: new Date(Date.now() + 86_400_000),
        isActive: true,
        usedCount: 0,
      }) as never,
    );
    const result = await service.checkout(dto({ promotionId: 8 }));
    expect(result.order).toMatchObject({
      subtotal: 300_000,
      discountAmount: 10_000,
      totalAmount: 290_000,
    });
    expect(result.items.map((i) => [i.discountAmount, i.totalAmount])).toEqual([
      [0, 200_000],
      [10_000, 90_000],
    ]);
  });

  it('picks the promo then base sell price and never the cost price', () => {
    const now = new Date();
    expect(
      currentSellPrice([
        { priceType: 'cost', price: 1 },
        { priceType: 'base', price: 100 },
        { priceType: 'promo', price: 90, endAt: new Date(now.getTime() + 1000) },
      ]),
    ).toBe(90);
    expect(currentSellPrice([{ priceType: 'cost', price: 1 }])).toBeUndefined();
  });

  it('turns legacy business details into an invoice request', async () => {
    taxInformation.resolveForOrder.mockResolvedValueOnce({
      taxInformationId: 4,
      invoiceBuyerType: 'company',
      invoiceName: 'Kido',
      invoiceTaxCode: '0101234567',
      invoiceAddress: null,
      invoiceEmail: 'kt@kido.vn',
      invoiceBuyerName: null,
    });
    await service.checkout(
      dto({
        customerType: CustomerType.BUSINESS,
        companyName: 'Kido',
        taxId: '0101234567',
        businessEmail: 'kt@kido.vn',
      }),
    );
    expect(customers.findOrCreateByPhone).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ customerType: 'business' }),
    );
    expect(taxInformation.resolveForOrder).toHaveBeenCalledWith(
      manager,
      5,
      { buyerType: 'company', name: 'Kido', taxCode: '0101234567', email: 'kt@kido.vn' },
      null,
      true,
    );
    expect(repos.orders.create).toHaveBeenCalledWith(
      expect.objectContaining({
        taxInformationId: 4,
        invoiceBuyerType: 'company',
        invoiceName: 'Kido',
        invoiceTaxCode: '0101234567',
        invoiceEmail: 'kt@kido.vn',
      }),
    );
  });

  it('passes a new invoice request through and requires the invoice address', async () => {
    const invoice = { name: 'Công ty Kido', taxCode: '0101234567', address: '1 Lê Lợi, Q.1' };
    await service.checkout(dto({ invoice }));
    expect(taxInformation.resolveForOrder).toHaveBeenCalledWith(manager, 5, invoice, null, false);
    expect(customers.findOrCreateByPhone).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ customerType: 'business' }),
    );
  });

  it('does not request an invoice by default', async () => {
    await service.checkout(dto());
    expect(taxInformation.resolveForOrder).toHaveBeenCalledWith(manager, 5, undefined, null, false);
  });

  describe('client prices', () => {
    it('ignores pricePerUnit from the browser', async () => {
      await service.checkout(dto({ items: [{ variantId: 1, quantity: 1, pricePerUnit: 1 }] }));
      expect(repos.items.create).toHaveBeenCalledWith(
        expect.objectContaining({ pricePerUnit: 100_000 }),
      );
    });

    it('lets an admin set a custom unit price', async () => {
      await service.checkout(
        dto({ items: [{ variantId: 1, quantity: 1, pricePerUnit: 90_000 }] }),
        undefined,
        {
          allowCustomPrice: true,
        },
      );
      expect(repos.items.create).toHaveBeenCalledWith(
        expect.objectContaining({ pricePerUnit: 90_000 }),
      );
    });
  });

  describe('checkoutBySale', () => {
    it('ignores prices sent by the sale and records the sale as creator', async () => {
      await service.checkoutBySale(
        25,
        5,
        dto({ items: [{ variantId: 1, quantity: 2, pricePerUnit: 1 }] }),
      );
      expect(addresses.resolveOrderAddress).toHaveBeenCalledWith(manager, 5, address, undefined);
      expect(taxInformation.resolveForOrder).toHaveBeenCalledWith(manager, 5, undefined, 25);
      expect(repos.orders.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: 5, subtotal: 200_000, createdBy: 25, ...shipping }),
      );
      expect(repos.items.create).toHaveBeenCalledWith(
        expect.objectContaining({ pricePerUnit: 100_000, createdBy: 25 }),
      );
    });

    it('requires a shipping address', async () => {
      addresses.resolveOrderAddress.mockResolvedValueOnce(null as never);
      await expect(
        service.checkoutBySale(25, 5, dto({ address: undefined })),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repos.orders.save).not.toHaveBeenCalled();
    });
  });
});
