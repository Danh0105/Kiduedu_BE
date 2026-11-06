import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PageView } from './entities/page-view.entity';

@Injectable()
export class TrackingService {
    constructor(
        @InjectRepository(PageView)
        private readonly pageViewRepo: Repository<PageView>,
    ) { }

    async getVisitorsStats() {
        const today = new Date();

        const thisWeekStart = new Date(today);
        thisWeekStart.setDate(today.getDate() - 6);

        const lastWeekStart = new Date(today);
        lastWeekStart.setDate(today.getDate() - 13);

        const lastWeekEnd = new Date(today);
        lastWeekEnd.setDate(today.getDate() - 7);

        const thisWeek = await this.pageViewRepo
            .createQueryBuilder('p')
            .select("DATE(p.createdAt)", "date")
            .addSelect("COUNT(DISTINCT p.ip)", "count")
            .where("p.createdAt >= :start", { start: thisWeekStart })
            .groupBy("date")
            .orderBy("date", "ASC")
            .getRawMany();

        const lastWeek = await this.pageViewRepo
            .createQueryBuilder('p')
            .select("DATE(p.createdAt)", "date")
            .addSelect("COUNT(DISTINCT p.ip)", "count")
            .where("p.createdAt BETWEEN :start AND :end", {
                start: lastWeekStart,
                end: lastWeekEnd,
            })
            .groupBy("date")
            .orderBy("date", "ASC")
            .getRawMany();

        return { thisWeek, lastWeek };
    }
}