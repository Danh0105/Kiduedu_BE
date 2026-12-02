import { HttpException, HttpStatus } from '@nestjs/common';

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 10;

export class PhoneAuthRateLimiter {
  private readonly windows = new Map<string, { expiresAt: number; attempts: number }>();
  private nextCleanupAt = 0;

  consume(ip: string, phone: string) {
    const now = Date.now();
    if (now >= this.nextCleanupAt) {
      for (const [key, window] of this.windows) {
        if (window.expiresAt <= now) this.windows.delete(key);
      }
      this.nextCleanupAt = now + WINDOW_MS;
    }

    const key = `${ip}/${phone}`;
    const window = this.windows.get(key);
    if (!window || window.expiresAt <= now) {
      this.windows.set(key, { expiresAt: now + WINDOW_MS, attempts: 1 });
      return;
    }
    if (window.attempts >= MAX_ATTEMPTS) {
      throw new HttpException(
        'Thao tác quá nhanh, vui lòng thử lại sau',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    window.attempts += 1;
  }
}
