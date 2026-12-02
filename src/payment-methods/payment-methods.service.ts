import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { SettingsService } from 'src/settings/services/setting-email.service';
import {
  PAYMENT_METHOD_CODES,
  PAYMENT_METHOD_LABELS,
  PaymentMethodCode,
  isPaymentMethodCode,
  paymentMethodSettingKey,
} from './payment-methods.constants';

export interface PaymentMethodView {
  code: PaymentMethodCode;
  label: string;
  enabled: boolean;
}

@Injectable()
export class PaymentMethodsService {
  constructor(private readonly settings: SettingsService) {}

  async list(): Promise<PaymentMethodView[]> {
    return Promise.all(
      PAYMENT_METHOD_CODES.map(async (code) => ({
        code,
        label: PAYMENT_METHOD_LABELS[code],
        enabled: await this.isEnabled(code),
      })),
    );
  }

  async isEnabled(code: PaymentMethodCode): Promise<boolean> {
    const value = await this.settings.get(paymentMethodSettingKey(code));
    return value !== 'false';
  }

  async setEnabled(code: string, enabled: boolean): Promise<PaymentMethodView> {
    if (!isPaymentMethodCode(code)) {
      throw new NotFoundException('Phương thức thanh toán không tồn tại');
    }
    if (!enabled) {
      const others = await this.list();
      if (!others.some((m) => m.code !== code && m.enabled)) {
        throw new BadRequestException('Phải bật ít nhất một phương thức thanh toán');
      }
    }
    await this.settings.set(paymentMethodSettingKey(code), String(enabled));
    return { code, label: PAYMENT_METHOD_LABELS[code], enabled };
  }

  /** Throws when a checkout tries to use a method the admin has turned off. */
  async assertEnabled(code: string | undefined | null): Promise<void> {
    const method = code ?? 'cod';
    if (!isPaymentMethodCode(method)) return; // the DTO validation owns unknown values
    if (!(await this.isEnabled(method))) {
      throw new BadRequestException(
        `Phương thức thanh toán "${PAYMENT_METHOD_LABELS[method]}" hiện đang tạm ngưng. Vui lòng chọn phương thức khác.`,
      );
    }
  }
}
