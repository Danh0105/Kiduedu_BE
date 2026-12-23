import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';

export interface Parcel {
  weightGram: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface Recipient {
  name: string;
  phone: string;
  address: string;
  ward: string;
  district: string;
  city: string;
}

export interface GhnOrderInput {
  parcel: Parcel;
  to: Recipient;
  content: string;
  codAmount?: number;
  clientOrderCode?: string;
  requiredNote?: string;
  note?: string;
}

interface GhnOrderResult {
  order_code: string;
  total_fee: number;
  expected_delivery_time: string | null;
}

/** Từ 20kg GHN bắt dùng dịch vụ hàng nặng (5). */
const HEAVY_FROM_GRAM = 20_000;

/** Client GHN (https://developer.ghn.vn). Token chỉ nằm ở server và không bao giờ được log. */
@Injectable()
export class GhnClient {
  private readonly logger = new Logger(GhnClient.name);
  private readonly http: AxiosInstance;
  readonly shopId: number;
  readonly enabled: boolean;

  constructor(cfg: ConfigService) {
    const token = cfg.get<string>('GHN_TOKEN') ?? '';
    this.shopId = Number(cfg.get<string>('GHN_SHOP_ID') ?? 0);
    this.enabled = Boolean(token && this.shopId);
    this.http = axios.create({
      baseURL: (cfg.get<string>('GHN_BASE_URL') || 'https://dev-online-gateway.ghn.vn').replace(
        /\/+$/,
        '',
      ),
      timeout: 10_000,
      validateStatus: () => true,
      maxRedirects: 0,
      headers: { Token: token, ShopId: String(this.shopId) },
    });
  }

  /** Tính phí + ngày giao dự kiến, không tạo vận đơn. */
  preview(input: GhnOrderInput) {
    return this.post<GhnOrderResult>('/v2/shipping-order/preview', orderBody(input));
  }

  /** Gửi lại cùng clientOrderCode thì GHN trả vận đơn đã tạo, không tạo trùng. */
  create(input: GhnOrderInput) {
    return this.post<GhnOrderResult>('/v2/shipping-order/create', orderBody(input));
  }

  async cancel(ghnOrderCode: string, reason?: string) {
    const [row] = await this.post<{ result: boolean; message: string }[]>(
      '/v2/switch-status/cancel',
      { order_codes: [ghnOrderCode], reason_code: 'GHN-CANCEL-OTHER', reason },
    );
    if (!row?.result)
      throw new BadRequestException(`GHN: ${row?.message ?? 'không huỷ được vận đơn'}`);
  }

  /** Link in nhãn, hết hạn sau khoảng 30 phút. */
  async printUrl(ghnOrderCode: string, size: string) {
    const { token } = await this.post<{ token: string }>('/v2/a5/gen-token', {
      order_codes: [ghnOrderCode],
    });
    return `${this.http.defaults.baseURL}/a5/public-api/print${size}?token=${encodeURIComponent(token)}`;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    if (!this.enabled) throw new ServiceUnavailableException('Chưa cấu hình kết nối GHN');
    let res: { status: number; data?: any };
    try {
      res = await this.http.post(`/shiip/public-api${path}`, body);
    } catch (e: any) {
      this.logger.error(`GHN ${path} lỗi mạng: ${e?.code ?? 'UNKNOWN'}`);
      throw new ServiceUnavailableException('Không kết nối được GHN, vui lòng thử lại');
    }
    if (res.status === 200 && res.data?.code === 200) return res.data.data as T;
    this.logger.warn(`GHN ${path} → ${res.status} ${res.data?.code_message ?? ''}`);
    if (res.status === 400)
      throw new BadRequestException(`GHN: ${res.data?.message ?? 'yêu cầu không hợp lệ'}`);
    throw new ServiceUnavailableException('GHN đang lỗi hoặc từ chối kết nối, vui lòng thử lại');
  }
}

function orderBody({
  parcel,
  to,
  content,
  codAmount = 0,
  clientOrderCode,
  requiredNote,
  note,
}: GhnOrderInput) {
  const size = {
    weight: parcel.weightGram,
    length: parcel.lengthCm,
    width: parcel.widthCm,
    height: parcel.heightCm,
  };
  return {
    payment_type_id: 2, // người nhận trả phí ship
    service_type_id: parcel.weightGram >= HEAVY_FROM_GRAM ? 5 : 2,
    required_note: requiredNote ?? 'CHOXEMHANGKHONGTHU',
    to_name: to.name,
    to_phone: to.phone.replace(/[\s.-]/g, '').replace(/^\+?84(?=\d{9}$)/, '0'),
    to_address: to.address,
    to_ward_name: to.ward,
    to_district_name: to.district,
    to_province_name: to.city,
    cod_amount: codAmount,
    content: content.slice(0, 2000),
    note,
    client_order_code: clientOrderCode,
    ...size,
    items: [{ name: content.slice(0, 512), quantity: 1, ...size }],
  };
}
