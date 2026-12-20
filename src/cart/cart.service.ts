import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Cart } from './entities/cart.entity';
import { CartItem } from './entities/cart-item.entity';
import { User } from '../users/entities/user.entity';

export interface CartLine {
  cartItemId: number;
  productDetailId: number;
  variantId: number;
  productId: number;
  productName: string;
  variantName: string;
  imageUrl: string | null;
  price: number | null;
  quantity: number;
}

interface CartRow {
  cart_item_id: number;
  quantity: number;
  product_detail_id: number;
  variant_name: string;
  product_id: number;
  product_name: string;
  image: string | null;
  price: string | null;
}

/** Giỏ hàng theo SKU: mọi thao tác dùng product_detail_id. */
@Injectable()
export class CartService {
  constructor(
    @InjectRepository(Cart) private readonly cartRepo: Repository<Cart>,
    @InjectRepository(CartItem) private readonly cartItemRepo: Repository<CartItem>,
    private readonly ds: DataSource,
  ) {}

  private async cartOf(userId: number): Promise<Cart> {
    const cart = await this.cartRepo.findOne({ where: { user: { user_id: userId } } });
    return cart ?? this.cartRepo.save(this.cartRepo.create({ user: { user_id: userId } as User }));
  }

  private assertQuantity(quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 1)
      throw new BadRequestException('Số lượng phải là số nguyên lớn hơn 0');
  }

  private async assertSku(productDetailId: number) {
    if (!Number.isInteger(productDetailId) || productDetailId < 1)
      throw new BadRequestException('Thiếu SKU (productDetailId / variantId)');
    const [row]: unknown[] = await this.ds.query(
      'SELECT 1 FROM product_details WHERE product_detail_id = $1 AND deleted_at IS NULL',
      [productDetailId],
    );
    if (!row)
      throw new BadRequestException(`SKU ${productDetailId} không tồn tại hoặc đã ngừng bán`);
  }

  async getCartByUser(userId: number) {
    const cart = await this.cartOf(userId);
    const rows: CartRow[] = await this.ds.query(
      `SELECT ci.cart_item_id, ci.quantity, d.product_detail_id, d.name AS variant_name,
              p.product_id, p.product_name, p.image,
              (SELECT pr.price FROM product_detail_prices pr
                WHERE pr.product_detail_id = d.product_detail_id
                  AND pr.price_type IN ('base', 'promo')
                  AND pr.start_at <= NOW() AND (pr.end_at IS NULL OR pr.end_at > NOW())
                ORDER BY CASE pr.price_type WHEN 'promo' THEN 0 WHEN 'base' THEN 1 ELSE 2 END, pr.start_at DESC
                LIMIT 1) AS price
         FROM cart_items ci
         JOIN product_details d ON d.product_detail_id = ci.product_detail_id
         JOIN products p ON p.product_id = d.product_id
        WHERE ci.cart_id = $1
        ORDER BY ci.cart_item_id`,
      [cart.cart_id],
    );
    const items: CartLine[] = rows.map((r) => ({
      cartItemId: Number(r.cart_item_id),
      productDetailId: Number(r.product_detail_id),
      variantId: Number(r.product_detail_id),
      productId: Number(r.product_id),
      productName: r.product_name,
      variantName: r.variant_name,
      imageUrl: r.image ?? null,
      price: r.price == null ? null : Number(r.price),
      quantity: Number(r.quantity),
    }));
    return { cart_id: cart.cart_id, items };
  }

  async addItem(userId: number, productDetailId: number, quantity: number) {
    this.assertQuantity(quantity);
    await this.assertSku(productDetailId);
    const cart = await this.cartOf(userId);
    const item = await this.cartItemRepo.findOne({
      where: { cart: { cart_id: cart.cart_id }, productDetailId },
    });
    if (item) item.quantity += quantity;
    await this.cartItemRepo.save(
      item ?? this.cartItemRepo.create({ cart, productDetailId, quantity }),
    );
    return this.getCartByUser(userId);
  }

  async updateItem(userId: number, productDetailId: number, quantity: number) {
    this.assertQuantity(quantity);
    const cart = await this.cartOf(userId);
    const item = await this.cartItemRepo.findOne({
      where: { cart: { cart_id: cart.cart_id }, productDetailId },
    });
    if (!item) throw new NotFoundException('Item not found in cart');
    item.quantity = quantity;
    await this.cartItemRepo.save(item);
    return this.getCartByUser(userId);
  }

  async removeItem(userId: number, productDetailId: number) {
    const cart = await this.cartOf(userId);
    await this.cartItemRepo.delete({ cart: { cart_id: cart.cart_id }, productDetailId });
    return this.getCartByUser(userId);
  }

  async clearCart(userId: number): Promise<void> {
    const cart = await this.cartOf(userId);
    await this.cartItemRepo.delete({ cart: { cart_id: cart.cart_id } });
  }
}
