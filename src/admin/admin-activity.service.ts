import { Repository } from "typeorm";
import { AdminAction } from "./action.enum";
import { AdminActivityLog } from "./admin-activity-log.entity";
import { AdminModule } from "./module.enum";
import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Request } from 'express';

@Injectable()
export class AdminActivityService {
    constructor(
        @InjectRepository(AdminActivityLog)
        private readonly repo: Repository<AdminActivityLog>,
    ) { }

    async log(params: {
        adminId: number;
        action: AdminAction;
        module: AdminModule;
        targetId?: number;
        description?: string;
        req?: Request;
    }) {
        const { req } = params;

        await this.repo.save({
            adminId: params.adminId,
            action: params.action,
            module: params.module,
            targetId: params.targetId,
            description: params.description,
            ipAddress: req?.socket?.remoteAddress,
            userAgent: req?.headers['user-agent'],
        });
    }
    async getLogs(params: {
        page: number;
        limit: number;
        adminId?: number;
        action?: string;
        module?: string;
        search?: string;
        from?: string;
        to?: string;
    }) {
        const {
            page,
            limit,
            adminId,
            action,
            module,
            search,
            from,
            to,
        } = params;

        const qb = this.repo
            .createQueryBuilder('log')
            .orderBy('log.createdAt', 'DESC');

        // 🔹 Lọc theo admin
        if (adminId) {
            qb.andWhere('log.adminId = :adminId', { adminId });
        }

        // 🔹 Lọc theo action
        if (action) {
            qb.andWhere('log.action = :action', { action });
        }

        // 🔹 Lọc theo module
        if (module) {
            qb.andWhere('log.module = :module', { module });
        }

        // 🔹 Tìm kiếm nội dung
        if (search) {
            qb.andWhere('log.description LIKE :search', {
                search: `%${search}%`,
            });
        }

        // 🔹 Lọc theo khoảng thời gian
        if (from && to) {
            qb.andWhere('log.createdAt BETWEEN :from AND :to', {
                from: new Date(from),
                to: new Date(to + 'T23:59:59'),
            });
        }

        const [data, total] = await qb
            .skip((page - 1) * limit)
            .take(limit)
            .getManyAndCount();

        return {
            data,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        };
    }


}
