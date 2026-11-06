import { Controller, Get } from '@nestjs/common';
import { TrackingService } from './tracking.service';

@Controller('tracking')
export class TrackingController {
    constructor(private readonly trackingService: TrackingService) { }

    @Get('visitors')
    getVisitors() {
        return this.trackingService.getVisitorsStats();
    }
}