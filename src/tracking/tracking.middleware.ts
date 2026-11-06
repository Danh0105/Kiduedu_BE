import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PageView } from './entities/page-view.entity';

@Injectable()
export class TrackingMiddleware implements NestMiddleware {
    constructor(
        @InjectRepository(PageView)
        private readonly pageViewRepo: Repository<PageView>,
    ) { }

    async use(req: Request, res: Response, next: NextFunction) {
        try {
            await this.pageViewRepo.save({
                userId: (req as any).user?.id ?? null,
                sessionId: req.cookies?.session_id ?? null,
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