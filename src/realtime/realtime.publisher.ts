import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/** Kênh Redis mà service realtime-services nghe. */
export const REALTIME_CHANNEL = 'kidoedu:realtime';

/** Phòng hợp lệ (phải khớp ALLOWED_ROOMS bên realtime-services). */
export const ROOM = {
  ordersStaff: 'orders:staff',
  user: (userId: number) => `user:${userId}`,
};

export interface RealtimeMessage {
  event: string;
  rooms: string[];
  data: Record<string, unknown>;
  at: string;
}

/**
 * Đẩy sự kiện realtime: chỉ PUBLISH lên Redis, không giữ kết nối socket.
 * Lỗi Redis không bao giờ làm hỏng nghiệp vụ (chỉ log).
 */
@Injectable()
export class RealtimePublisher implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimePublisher.name);
  private redis: Redis | null = null;

  constructor(private readonly config: ConfigService) {}

  private client() {
    if (!this.redis) {
      this.redis = new Redis({
        host: this.config.get<string>('REDIS_HOST', '127.0.0.1'),
        port: Number(this.config.get('REDIS_PORT', 6379)),
        password: this.config.get<string>('REDIS_PASSWORD') || undefined,
        lazyConnect: false,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.redis.on('error', (error) => this.logger.warn(`Redis: ${error.message}`));
    }
    return this.redis;
  }

  async publish(event: string, rooms: string[], data: Record<string, unknown>) {
    if (this.config.get('REALTIME_ENABLED', 'true') === 'false' || !rooms.length) return;
    const message: RealtimeMessage = { event, rooms, data, at: new Date().toISOString() };
    try {
      await this.client().publish(REALTIME_CHANNEL, JSON.stringify(message));
    } catch (error) {
      this.logger.warn(`Không gửi được ${event}: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
