import { Controller, Get, Post, Body } from '@nestjs/common';
import { FeedbackService } from './feedback.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  @Get()
  getAll() {
    return this.feedbackService.findAll();
  }

  @Post()
  async create(@Body() data: CreateFeedbackDto) {
    const feedback = await this.feedbackService.create(data);
    return {
      message: 'Cảm ơn bạn đã gửi góp ý!',
      feedback,
    };
  }
}
