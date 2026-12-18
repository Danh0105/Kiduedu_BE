import { HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { randomUUID } from 'node:crypto';

/**
 * Client server-to-server tới manufacturing-services (/v1), OAuth2 client_credentials.
 * Token giữ trong bộ nhớ; secret không bao giờ được log.
 */
@Injectable()
export class ManufacturingClient {
  private readonly logger = new Logger(ManufacturingClient.name);
  private readonly http: AxiosInstance;
  private readonly tenantId: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private token: { value: string; expiresAt: number } | null = null;
  private tokenInFlight: Promise<string> | null = null;

  constructor(cfg: ConfigService) {
    this.tenantId = cfg.get<string>('MANUFACTURING_TENANT_ID') ?? '';
    this.clientId = cfg.get<string>('MANUFACTURING_CLIENT_ID') ?? '';
    this.clientSecret = cfg.get<string>('MANUFACTURING_CLIENT_SECRET') ?? '';
    this.http = axios.create({
      baseURL: (cfg.get<string>('MANUFACTURING_URL') ?? '').replace(/\/+$/, ''),
      timeout: Number(cfg.get<string>('MANUFACTURING_TIMEOUT_MS') ?? 10_000),
      validateStatus: () => true,
      maxRedirects: 0,
    });
  }

  get enabled(): boolean {
    return Boolean(
      this.http.defaults.baseURL && this.tenantId && this.clientId && this.clientSecret,
    );
  }

  get<T = any>(path: string, query?: Record<string, unknown>, actor?: number): Promise<T> {
    return this.request<T>('GET', path, undefined, query, actor);
  }

  post<T = any>(path: string, body: unknown, actor?: number): Promise<T> {
    return this.request<T>('POST', path, body ?? {}, undefined, actor);
  }

  patch<T = any>(path: string, body: unknown, actor?: number): Promise<T> {
    return this.request<T>('PATCH', path, body, undefined, actor);
  }

  private async request<T>(
    method: string,
    path: string,
    body: unknown,
    query: Record<string, unknown> | undefined,
    actor?: number,
  ): Promise<T> {
    if (!this.enabled)
      throw new ServiceUnavailableException('Chưa cấu hình kết nối manufacturing-services');
    const send = async () => {
      try {
        return await this.http.request({
          method,
          url: path,
          params: query
            ? Object.fromEntries(
                Object.entries(query).filter(([, v]) => v !== undefined && v !== ''),
              )
            : undefined,
          data: body,
          headers: {
            Authorization: 'Bearer ' + (await this.getToken()),
            'X-Tenant-Id': this.tenantId,
            ...(method !== 'GET' ? { 'Idempotency-Key': randomUUID() } : {}),
            ...(actor ? { 'X-Actor-Id': String(actor) } : {}),
          },
        });
      } catch (e: any) {
        this.logger.error(
          `manufacturing-services ${method} ${path} lỗi mạng: ${e?.code ?? e?.message}`,
        );
        throw new ServiceUnavailableException('Không kết nối được manufacturing-services');
      }
    };
    let res = await send();
    if (res.status === 401) {
      this.token = null;
      res = await send();
    }
    if (res.status >= 200 && res.status < 300) return res.data as T;
    const err = res.data?.error ?? {};
    // 5xx của service là lỗi phía mình, không lộ chi tiết; 4xx trả nguyên mã + thông điệp nghiệp vụ.
    if (res.status >= 500 || res.status === 401 || res.status === 403) {
      this.logger.error(
        `manufacturing-services ${method} ${path} → ${res.status} ${err.code ?? ''}`,
      );
      throw new ServiceUnavailableException('manufacturing-services đang lỗi, thử lại sau');
    }
    throw new HttpException(
      {
        statusCode: res.status,
        code: err.code,
        message: err.message ?? 'Yêu cầu không hợp lệ',
        details: err.details,
      },
      res.status,
    );
  }

  private async getToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    this.tokenInFlight ??= (async () => {
      try {
        const res = await this.http.post('/v1/oauth/token', {
          grant_type: 'client_credentials',
          client_id: this.clientId,
          client_secret: this.clientSecret,
        });
        if (res.status !== 200 || !res.data?.access_token) {
          this.logger.error(`Lấy token manufacturing-services thất bại: ${res.status}`);
          throw new ServiceUnavailableException('Không xác thực được với manufacturing-services');
        }
        this.token = {
          value: res.data.access_token,
          expiresAt: Date.now() + Number(res.data.expires_in ?? 300) * 1000,
        };
        return this.token.value;
      } finally {
        this.tokenInFlight = null;
      }
    })();
    return this.tokenInFlight;
  }
}
