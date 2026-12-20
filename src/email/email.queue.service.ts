// src/email/email.queue.service.ts
import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import type {
  EmailJobData,
  OrderNotifySource,
  OrderSuccessNotifyJobData,
  VerifyEmailJobData,
  YepInvitationJobData,
} from './email.jobs';

@Injectable()
export class EmailQueueService {
  constructor(@InjectQueue('emailQueue') private emailQueue: Queue<EmailJobData>) {}

  async addVerifyEmailJob(email: string, token: string) {
    await this.emailQueue.add('sendVerifyEmail', { email, token } satisfies VerifyEmailJobData, {
      attempts: 5,
      backoff: 5000,
      removeOnComplete: true,
      removeOnFail: false,
    });
  }
  async addOrderSuccessNotifyJob(order: OrderNotifySource) {
    await this.emailQueue.add('sendOrderSuccessNotify', {
      orderId: order.orderId ?? order.id,
      total: order.totalAmount,
      userEmail: order.user.email,
    } satisfies OrderSuccessNotifyJobData);
  }
  async addYepInvitationJob(data: YepInvitationJobData) {
    await this.emailQueue.add('sendYepInvitation', data, {
      attempts: 5,
      backoff: 5000,
      removeOnComplete: true,
      removeOnFail: false,
    });
  }
}
