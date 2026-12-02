import { jest } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SettingsService } from 'src/settings/services/setting-email.service';
import { PaymentMethodsService } from './payment-methods.service';

function setup(initial: Record<string, string> = {}) {
  const store = { ...initial };
  const settings = {
    get: jest.fn(async (key: string) => store[key] ?? null),
    set: jest.fn(async (key: string, value: string) => {
      store[key] = value;
      return { key, value };
    }),
  };
  return { store, service: new PaymentMethodsService(settings as unknown as SettingsService) };
}

describe('PaymentMethodsService', () => {
  it('treats methods without a setting as enabled', async () => {
    const { service } = setup({ 'payment_method.momo.enabled': 'false' });
    const list = await service.list();
    expect(list.map((m) => [m.code, m.enabled])).toEqual([
      ['cod', true],
      ['momo', false],
      ['vnpay', true],
      ['vietqr', true],
    ]);
  });

  it('stores the toggle and blocks checkout with a disabled method', async () => {
    const { service, store } = setup();
    await service.setEnabled('vnpay', false);
    expect(store['payment_method.vnpay.enabled']).toBe('false');
    await expect(service.assertEnabled('vnpay')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.assertEnabled('cod')).resolves.toBeUndefined();
    await service.setEnabled('vnpay', true);
    await expect(service.assertEnabled('vnpay')).resolves.toBeUndefined();
  });

  it('falls back to cod when no method is sent', async () => {
    const { service } = setup({ 'payment_method.cod.enabled': 'false' });
    await expect(service.assertEnabled(undefined)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to turn off the last enabled method', async () => {
    const { service } = setup({
      'payment_method.cod.enabled': 'false',
      'payment_method.momo.enabled': 'false',
      'payment_method.vnpay.enabled': 'false',
    });
    await expect(service.setEnabled('vietqr', false)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown codes', async () => {
    const { service } = setup();
    await expect(service.setEnabled('paypal', true)).rejects.toBeInstanceOf(NotFoundException);
  });
});
