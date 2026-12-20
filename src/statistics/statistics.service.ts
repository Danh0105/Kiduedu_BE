import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '../orders/entities/order.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { User } from '../users/entities/user.entity';
import { Product } from '../products/entities/product.entity';

/** Dòng SQL thô (pg trả SUM/COUNT dạng chuỗi). */
export interface RevenueByMonthRow {
  month: Date;
  revenue: string | null;
}

export interface TopProductRow {
  product_id: number;
  product_name: string;
  total_sold: string;
}

export interface TopCustomerRow {
  customer_id: number;
  user_id: number | null;
  username: string | null;
  total_spent: string;
}

export interface OrderStatusCountRow {
  status: string;
  total: string;
}

@Injectable()
export class StatisticsService {
  constructor(
    @InjectRepository(Order) private ordersRepo: Repository<Order>,
    @InjectRepository(OrderItem) private orderItemsRepo: Repository<OrderItem>,
    @InjectRepository(User) private usersRepo: Repository<User>,
    @InjectRepository(Product) private productsRepo: Repository<Product>,
  ) {}

  /** Doanh thu theo tháng */
  async revenueByMonth(year: number): Promise<RevenueByMonthRow[]> {
    return this.ordersRepo.query<RevenueByMonthRow[]>(
      `
      SELECT DATE_TRUNC('month', order_date) AS month,
             SUM(total_amount) AS revenue
      FROM orders
      WHERE status IN ('Shipped', 'Completed') AND EXTRACT(YEAR FROM order_date) = $1
      GROUP BY month
      ORDER BY month
      `,
      [year],
    );
  }

  /** Top sản phẩm bán chạy */
  async topProducts(limit = 5): Promise<TopProductRow[]> {
    return this.orderItemsRepo.query<TopProductRow[]>(
      `
      SELECT p.product_id, p.product_name, SUM(oi.quantity) AS total_sold
      FROM order_items oi
      JOIN product_details pv ON pv.product_detail_id = oi.product_detail_id
      JOIN products p ON p.product_id = pv.product_id
      GROUP BY p.product_id, p.product_name
      ORDER BY total_sold DESC
      LIMIT $1
      `,
      [limit],
    );
  }

  /** Top khách hàng chi tiêu nhiều */
  async topCustomers(limit = 5): Promise<TopCustomerRow[]> {
    return this.ordersRepo.query<TopCustomerRow[]>(
      `
      SELECT c.id AS customer_id, c.user_id, c.full_name AS username, SUM(o.total_amount) AS total_spent
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.status IN ('Shipped', 'Completed')
      GROUP BY c.id, c.user_id, c.full_name
      ORDER BY total_spent DESC
      LIMIT $1
      `,
      [limit],
    );
  }

  /** Thống kê số đơn theo trạng thái */
  async orderStatusCount(): Promise<OrderStatusCountRow[]> {
    return this.ordersRepo.query<OrderStatusCountRow[]>(
      `
      SELECT status, COUNT(*) AS total
      FROM orders
      GROUP BY status
      `,
    );
  }
}
