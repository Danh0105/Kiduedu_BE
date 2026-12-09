import { ValidationPipe } from '@nestjs/common';
import { CreateTaxInformationDto } from './dto/tax-information.dto';
import { normalizeTaxCode } from './tax-code';

describe('normalizeTaxCode', () => {
  it.each([
    ['0101234567', '0101234567'],
    [' 0101 234 567 ', '0101234567'],
    ['0101234567-001', '0101234567-001'],
    ['0101234567001', '0101234567-001'],
    ['001203012345', '001203012345'],
  ])('%s → %s', (input, expected) => expect(normalizeTaxCode(input)).toBe(expected));

  it.each(['', '0101', '01012345678', 'abc0101234567', '0101234567-01'])('rejects %s', (input) =>
    expect(normalizeTaxCode(input)).toBeNull(),
  );
});

describe('CreateTaxInformationDto', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  const meta = { type: 'body', metatype: CreateTaxInformationDto } as const;

  it('requires a tax code for a company and normalises it', async () => {
    await expect(pipe.transform({ name: 'Kido', address: '1 Lê Lợi' }, meta)).rejects.toBeDefined();
    await expect(
      pipe.transform({ name: 'Kido', address: '1 Lê Lợi', taxCode: '0101 234 567 001' }, meta),
    ).resolves.toMatchObject({ taxCode: '0101234567-001' });
  });

  it('lets an individual skip the tax code', async () => {
    await expect(
      pipe.transform({ buyerType: 'individual', name: 'Nguyễn An', address: '1 Lê Lợi' }, meta),
    ).resolves.toMatchObject({ name: 'Nguyễn An' });
  });

  it('requires the invoice address', async () => {
    await expect(
      pipe.transform({ name: 'Kido', taxCode: '0101234567' }, meta),
    ).rejects.toBeDefined();
  });
});
