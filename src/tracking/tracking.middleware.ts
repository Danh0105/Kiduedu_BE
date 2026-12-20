import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PageView } from './entities/page-view.entity';
import type { RequestUser } from '../common/auth/auth-request';

/** Middleware chạy trước guard nên req.user thường chưa có; giữ nguyên cách đọc `user.id` cũ. */
type TrackedUser = RequestUser & { id?: number };

@Injectable()
export class TrackingMiddleware implements NestMiddleware {
  constructor(
    @InjectRepository(PageView)
    private readonly pageViewRepo: Repository<PageView>,
  ) {}

  async use(req: Request, res: Response, next: NextFunction) {
    const user: TrackedUser | undefined = req.user;
    const cookies = req.cookies as Record<string, string | undefined> | undefined;
    try {
      await this.pageViewRepo.save({
        userId: user?.id ?? null,
        sessionId: cookies?.session_id ?? null,
        path: req.originalUrl,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
    } catch (err) {
      console.error('Tracking error:', err);
    }

    next();
  }
}
