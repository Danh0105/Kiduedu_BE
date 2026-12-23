import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  CustomerAddressService,
  type OrderShippingSnapshot,
} from 'src/customer-address/customer-address.service';
import { CustomersService } from 'src/customers/customers.service';
import { Customer, CustomerType } from 'src/customers/entities/customer.entity';
import { EmailQueueService } from 'src/email/email.queue.service';
import { PaymentMethodsService } from 'src/payment-methods/payment-methods.service';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { Promotion } from 'src/promotions/entities/promotion.entity';
import { allocateDiscount, computeDiscount, PromotionLine } from 'src/promotions/promotion-rules';
import { loadAncestorIds } from 'src/categories/category-tree';
import { CheckoutDto } from './dto/checkout.dto';
import { Order } from './entities/order.entity';
import { CustomerSale } from 'src/customers/entities/customer-sale.entity';
import { OrderItem } from './entities/order-item.entity';
import {
  TaxInformationService,
  type InvoiceSnapshot,
} from 'src/tax-information/tax-information.service';
import type { OrderInvoiceDto } from 'src/tax-information/dto/tax-information.dto';
import { OrderStatus } from './order-status.enum';
import { backorderDays } from './stock-shortage';
import { ShippingQuoteService } from 'src/shipping/shipping-quote.service';
import { withItemAlias, withOrderAlias } from './order-response';
import { currentSellPrice } from 'src/product-details/sell-price';

type SellPrice = Parameters<typeof currentSellPrice>[0] extends (infer T)[] | undefined ? T : never;

export { currentSellPrice };

/**
 * Đặt hàng: luôn tạo đơn. Khách đăng nhập dùng hồ sơ của tài khoản; khách không đăng nhập được
 * tìm/tạo hồ sơ theo SĐT (không tạo tài khoản users).
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly db: DataSource,
    private readonly customers: CustomersService,
    private readonly addresses: CustomerAddressService,
    private readonly paymentMethods: PaymentMethodsService,
    private readonly emails: EmailQueueService,
    private readonly taxInformation: TaxInformationService,
    private readonly shippingQuotes: ShippingQuoteService,
  ) {}

  /**
   * allowCustomPrice: chỉ admin (đã xác thực) được dùng pricePerUnit gửi lên; mọi người khác luôn trả giá
   * bán hiện hành — không tin giá từ trình duyệt.
   */
  async checkout(
    dto: CheckoutDto,
    accountUserId?: number,
    { allowCustomPrice = false }: { allowCustomPrice?: boolean } = {},
  ) {
    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('Đơn hàng phải có ít nhất 1 sản phẩm');
    }
    await this.paymentMethods.assertEnabled(dto.paymentMethod);
    if (!allowCustomPrice) dto = withoutClientPrices(dto);

    const result = await this.db.transaction(async (m) => {
      const customer = await this.resolveCustomer(m, dto, accountUserId);
      const shippingAddress = await this.addresses.resolveOrderAddress(
        m,
        customer.id,
        dto.customerAddressId === undefined ? dto.address : undefined,
        dto.customerAddressId,
      );
      const legacy = legacyInvoice(dto);
      const invoice = await this.taxInformation.resolveForOrder(
        m,
        customer.id,
        dto.invoice ?? legacy,
        accountUserId ?? null,
        !dto.invoice && !!legacy,
      );
      const { order, items } = await this.createOrder(
        m,
        dto,
        customer,
        accountUserId ?? null,
        shippingAddress,
        invoice,
      );
      return { customer, order, items };
    });

    return this.finish(result);
  }

  /**
   * Sale tạo đơn cho khách của mình (đã kiểm tra quyền ở SalesService). Giá luôn lấy giá bán hiện hành,
   * không nhận pricePerUnit từ sale. Đơn được gắn sale_id qua customer_sale như checkout thường.
   */
  async checkoutBySale(saleId: number, customerId: number, dto: CheckoutDto) {
    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('Đơn hàng phải có ít nhất 1 sản phẩm');
    }
    await this.paymentMethods.assertEnabled(dto.paymentMethod);
    const safe = withoutClientPrices(dto);

    const result = await this.db.transaction(async (m) => {
      const customer = await m.getRepository(Customer).findOneBy({ id: customerId });
      if (!customer) throw new NotFoundException('Khách hàng không tồn tại');
      const shipping = await this.addresses.resolveOrderAddress(
        m,
        customer.id,
        safe.customerAddressId === undefined ? safe.address : undefined,
        safe.customerAddressId,
      );
      if (!shipping) throw new BadRequestException('Vui lòng nhập địa chỉ giao hàng');
      const invoice = await this.taxInformation.resolveForOrder(
        m,
        customer.id,
        safe.invoice,
        saleId,
      );
      const { order, items } = await this.createOrder(
        m,
        safe,
        customer,
        customer.userId,
        shipping,
        invoice,
        saleId,
      );
      return { customer, order, items };
    });
    return this.finish(result);
  }

  private async finish({
    customer,
    order,
    items,
  }: {
    customer: Customer;
    order: Order;
    items: OrderItem[];
  }) {
    if (customer.email) {
      await this.emails
        .addOrderSuccessNotifyJob({
          orderId: order.id,
          totalAmount: order.totalAmount,
          user: { email: customer.email },
        })
        .catch(() => undefined);
    }

    // Chạy nền: GHN chậm hoặc lỗi không được ảnh hưởng tới việc đặt hàng.
    void this.shippingQuotes
      .saveEstimate(
        order,
        items.map((item) => ({ variantId: item.variantId!, quantity: item.quantity })),
      )
      .catch(() => undefined);

    return {
      customer: {
        id: customer.id,
        fullName: customer.fullName,
        phone: customer.phone,
        customerType: customer.customerType,
        hasAccount: customer.userId !== null,
      },
      order: withOrderAlias({ ...order, items: undefined }),
      items: items.map(withItemAlias),
    };
  }

  private async resolveCustomer(m: EntityManager, dto: CheckoutDto, accountUserId?: number) {
    const business =
      dto.customerType === CustomerType.BUSINESS ||
      (!!dto.invoice &&
        dto.invoice.taxInformationId === undefined &&
        (dto.invoice.buyerType ?? 'company') === 'company');
    const profile = {
      fullName: dto.fullName?.trim() || dto.username?.trim() || dto.address?.full_name,
      email: dto.email,
      customerType: business ? CustomerType.BUSINESS : dto.customerType,
      dateOfBirth: dto.dateOfBirth,
    };

    if (accountUserId !== undefined) {
      const customer = await this.customers.forUser(m, accountUserId);
      if (business && customer.customerType !== CustomerType.BUSINESS) {
        customer.customerType = CustomerType.BUSINESS;
        return m.getRepository(Customer).save(customer);
      }
      return customer;
    }

    if (dto.customerAddressId !== undefined) {
      // Chọn lại địa chỉ cũ: chỉ hồ sơ vãng lai đúng SĐT mới dùng được địa chỉ trong sổ của nó.
      const phone = this.customers.requirePhone(dto.guestPhone);
      const customer = await this.customers.findGuestByPhone(m, phone);
      if (!customer) throw new BadRequestException('Địa chỉ giao hàng không hợp lệ');
      return customer;
    }

    if (!dto.address) throw new BadRequestException('Vui lòng nhập địa chỉ giao hàng');
    const phone = this.customers.requirePhone(dto.guestPhone ?? dto.address.phone_number);
    return this.customers.findOrCreateByPhone(m, { ...profile, phone, source: 'guest' });
  }

  private async createOrder(
    m: EntityManager,
    dto: CheckoutDto,
    customer: Customer,
    accountUserId: number | null,
    shipping: OrderShippingSnapshot | null,
    invoice: InvoiceSnapshot | null,
    actorId: number | null = accountUserId,
  ) {
    const variantIds = [...new Set(dto.items.map((item) => Number(item.variantId)))];
    const variants = await m.getRepository(ProductVariant).find({
      where: { productDetailId: In(variantIds) },
      relations: { product: true, prices: true },
    });
    const byId = new Map(variants.filter((v) => !v.deletedAt).map((v) => [v.productDetailId, v]));
    const missing = variantIds.filter((id) => !byId.has(id));
    if (missing.length) {
      throw new BadRequestException(`SKU không tồn tại hoặc đã ngừng bán: ${missing.join(', ')}`);
    }

    const lines = dto.items.map((item) => {
      const variant = byId.get(Number(item.variantId))!;
      const price =
        item.pricePerUnit !== undefined
          ? Number(item.pricePerUnit)
          : currentSellPrice((variant as unknown as { prices?: SellPrice[] }).prices);
      if (price === undefined || !Number.isFinite(price)) {
        throw new BadRequestException(`Không xác định được giá cho SKU ${item.variantId}`);
      }
      return {
        variant,
        quantity: Number(item.quantity),
        price,
        gross: price * Number(item.quantity),
      };
    });

    const subtotal = lines.reduce((sum, line) => sum + line.gross, 0);
    if (subtotal <= 0) throw new BadRequestException('Tổng tiền hàng không hợp lệ');

    let promotion: Promotion | null = null;
    let discounts = lines.map(() => 0);
    if (dto.promotionId) {
      promotion = await m.getRepository(Promotion).findOne({
        where: { id: dto.promotionId, isActive: true },
        lock: { mode: 'pessimistic_write' }, // chống dùng quá số lượt
      });
      if (!promotion) throw new BadRequestException('Khuyến mãi không hợp lệ');

      // KM theo danh mục áp cho cả danh mục con → cần chuỗi danh mục cha của từng dòng.
      const ancestors =
        promotion.type === 'CATEGORY'
          ? await loadAncestorIds(
              m,
              lines.map((line) => Number(line.variant.product?.categoryId)),
            )
          : new Map<number, number[]>();
      const promoLines: PromotionLine[] = lines.map((line) => {
        const categoryId = line.variant.product?.categoryId ?? null;
        return {
          productDetailId: line.variant.productDetailId,
          productId: line.variant.productId,
          categoryId,
          categoryIds:
            categoryId == null ? [] : (ancestors.get(Number(categoryId)) ?? [categoryId]),
          amount: line.gross,
        };
      });
      try {
        const { discountAmount } = computeDiscount(promotion, promoLines);
        discounts = allocateDiscount(promotion, promoLines, discountAmount);
      } catch (error) {
        throw new BadRequestException((error as Error).message);
      }
    }

    const discountAmount = discounts.reduce((sum, value) => sum + value, 0);
    // Sale giới thiệu khách (nếu có) được chốt vào đơn để tính KPI.
    const referral = await m.getRepository(CustomerSale).findOneBy({ customerId: customer.id });
    // Tính trước khi lưu, để không tự đếm chính đơn này.
    const extraDays = await backorderDays(
      m,
      lines.map((line) => ({ variantId: line.variant.productDetailId, quantity: line.quantity })),
    );
    const orders = m.getRepository(Order);
    const order = await orders.save(
      orders.create({
        userId: accountUserId,
        customerId: customer.id,
        recipientName: shipping?.recipientName ?? null,
        recipientPhone: shipping?.recipientPhone ?? null,
        fullAddress: shipping?.fullAddress ?? null,
        ward: shipping?.ward ?? null,
        district: shipping?.district ?? null,
        city: shipping?.city ?? null,
        taxInformationId: invoice?.taxInformationId ?? null,
        invoiceBuyerType: invoice?.invoiceBuyerType ?? null,
        invoiceName: invoice?.invoiceName ?? null,
        invoiceTaxCode: invoice?.invoiceTaxCode ?? null,
        invoiceAddress: invoice?.invoiceAddress ?? null,
        invoiceEmail: invoice?.invoiceEmail ?? null,
        invoiceBuyerName: invoice?.invoiceBuyerName ?? null,
        subtotal,
        discountAmount,
        totalAmount: subtotal - discountAmount,
        status: OrderStatus.Pending,
        paymentMethod: dto.paymentMethod,
        paymentStatus: 'Pending',
        backorderDays: extraDays,
        promotionId: promotion?.id ?? null,
        saleId: referral?.saleId ?? null,
        createdBy: actorId,
        updatedBy: actorId,
      }),
    );

    const orderItems = m.getRepository(OrderItem);
    const items = await orderItems.save(
      lines.map((line, i) =>
        orderItems.create({
          orderId: order.id,
          variantId: line.variant.productDetailId,
          quantity: line.quantity,
          pricePerUnit: line.price,
          discountAmount: discounts[i],
          totalAmount: line.gross - discounts[i],
          createdBy: actorId,
          updatedBy: actorId,
        }),
      ),
    );

    if (promotion) {
      promotion.usedCount += 1;
      await m.getRepository(Promotion).save(promotion);
    }
    return { order, items };
  }
}

/**
 * FE cũ gửi khách doanh nghiệp bằng companyName / taxId / businessEmail (chưa có địa chỉ hoá đơn):
 * coi như yêu cầu xuất hoá đơn công ty.
 */
function legacyInvoice(dto: CheckoutDto): OrderInvoiceDto | undefined {
  if (dto.customerType !== CustomerType.BUSINESS || !dto.taxId?.trim()) return undefined;
  return {
    buyerType: 'company',
    name: dto.companyName?.trim() || dto.fullName?.trim() || dto.username?.trim(),
    taxCode: dto.taxId,
    email: dto.businessEmail ?? dto.email,
  };
}

/** Bỏ pricePerUnit do client gửi: giá luôn lấy từ product_detail_prices. */
function withoutClientPrices(dto: CheckoutDto): CheckoutDto {
  return { ...dto, items: dto.items.map(({ variantId, quantity }) => ({ variantId, quantity })) };
}
