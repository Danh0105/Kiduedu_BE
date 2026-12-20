import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Feedback } from './feedback.entity';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

@Injectable()
export class FeedbackService {
  constructor(
    @InjectRepository(Feedback)
    private readonly feedbackRepo: Repository<Feedback>,
  ) {}

  findAll() {
    return this.feedbackRepo.find({
      order: { createdAt: 'DESC' },
    });
  }

  async create(data: CreateFeedbackDto) {
    const feedback = this.feedbackRepo.create(data);
    return await this.feedbackRepo.save(feedback);
  }
}
