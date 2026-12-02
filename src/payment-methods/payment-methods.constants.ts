export const PAYMENT_METHOD_CODES = ['cod', 'momo', 'vnpay', 'vietqr'] as const;

export type PaymentMethodCode = (typeof PAYMENT_METHOD_CODES)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  cod: 'Thanh toán khi nhận hàng (COD)',
  momo: 'Ví MoMo',
  vnpay: 'VNPay',
  vietqr: 'Chuyển khoản ngân hàng (VietQR)',
};

/** system_settings key; a missing row means the method is enabled. */
export const paymentMethodSettingKey = (code: PaymentMethodCode) => `payment_method.${code}.enabled`;

export const isPaymentMethodCode = (code: unknown): code is PaymentMethodCode =>
  typeof code === 'string' && (PAYMENT_METHOD_CODES as readonly string[]).includes(code);
