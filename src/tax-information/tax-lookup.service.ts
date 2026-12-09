import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import axios from 'axios';
import { normalizeTaxCode } from './tax-code';

export interface TaxLookupResult {
  found: boolean;
  taxCode: string;
  name?: string;
  address?: string;
  /** Trạng thái theo Cục Thuế, vd "NNT đang hoạt động". */
  status?: string | null;
  active?: boolean;
  source: 'vietqr';
  /** Dữ liệu tổng hợp từ Cục Thuế, có thể trễ ~1 tháng: chỉ dùng để gợi ý, người dùng tự kiểm tra lại. */
  note: string;
}

const CACHE_TTL_MS = 3 * 24 * 3600_000;
const MISS_TTL_MS = 3600_000;
const NOTE =
  'Dữ liệu tham khảo (VietQR, tổng hợp từ Cục Thuế, có thể trễ khoảng 1 tháng). Kiểm tra lại tại tracuunnt.gdt.gov.vn khi cần.';

/** Gợi ý tên / địa chỉ theo MST qua API công khai của VietQR (tracuunnt.gdt.gov.vn có captcha, không gọi tự động được). */
@Injectable()
export class TaxLookupService {
  private readonly logger = new Logger(TaxLookupService.name);

  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  async lookup(input: string): Promise<TaxLookupResult> {
    const taxCode = normalizeTaxCode(input);
    if (!taxCode) throw new BadRequestException('Mã số thuế không hợp lệ');
    if (/^\d{12}$/.test(taxCode)) {
      // Số định danh cá nhân: không có nguồn tra cứu công khai.
      return {
        found: false,
        taxCode,
        source: 'vietqr',
        note: 'Không tra cứu được mã số thuế cá nhân (CCCD).',
      };
    }

    const key = `tax-lookup:${taxCode}`;
    const cached = await this.cache.get<TaxLookupResult>(key).catch(() => undefined);
    if (cached) return cached;

    type VietQrBusiness = {
      code?: string;
      data?: { name?: string; address?: string; status?: string } | null;
    };
    let data: VietQrBusiness;
    try {
      const res = await axios.get<VietQrBusiness>(
        `https://api.vietqr.io/v2/business/${encodeURIComponent(taxCode)}`,
        {
          timeout: 6000,
        },
      );
      data = res.data;
    } catch (error) {
      this.logger.warn(`VietQR lookup ${taxCode} failed: ${(error as Error).message}`);
      // Không cache lỗi mạng; FE cho nhập tay.
      return {
        found: false,
        taxCode,
        source: 'vietqr',
        note: 'Không tra cứu được lúc này, vui lòng nhập tay.',
      };
    }

    const info = data?.code === '00' ? data.data : null;
    const result: TaxLookupResult = info?.name
      ? {
          found: true,
          taxCode,
          name: info.name,
          address: info.address ?? '',
          status: info.status ?? null,
          active: /đang hoạt động/i.test(info.status ?? ''),
          source: 'vietqr',
          note: NOTE,
        }
      : { found: false, taxCode, source: 'vietqr', note: 'Không tìm thấy mã số thuế.' };
    await this.cache
      .set(key, result, result.found ? CACHE_TTL_MS : MISS_TTL_MS)
      .catch(() => undefined);
    return result;
  }
}
