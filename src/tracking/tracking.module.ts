import { Module, MiddlewareConsumer, RequestMethod } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PageView } from './entities/page-view.entity';
import { TrackingMiddleware } from './tracking.middleware';
import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';

@Module({
    imports: [TypeOrmModule.forFeature([PageView])],
    providers: [TrackingService],
    controllers: [TrackingController],
})
export class TrackingModule {
    configure(consumer: MiddlewareConsumer) {
        consumer
            .apply(TrackingMiddleware)
            .forRoutes({ path: '*', method: RequestMethod.ALL });
    }
}