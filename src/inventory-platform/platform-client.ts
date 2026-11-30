import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { randomUUID } from 'node:crypto';
import { InventoryPlatformConfig } from './inventory-platform.config';
import { PlatformError } from './platform-errors';

export interface PlatformRequestOptions {
  idempotencyKey?: string;
  actorId?: string | number | null;
  /** Number of attempts for transient failures (default 3). */
  attempts?: number;
}

export type HttpLike = (
  config: AxiosRequestConfig,
) => Promise<{ status: number; data: unknown; headers?: unknown }>;

const RETRY_STATUSES = new Set([408, 429, 502, 503, 504]);

/**
 * Thin client for Inventory Platform /v1 (server-to-server).
 * - OAuth2 client_credentials token cached in memory, single-flight refresh, refreshed once on 401 TOKEN_EXPIRED.
 * - Mutations always carry an Idempotency-Key that stays the same across retries.
 * - Retries only network errors/timeouts/408/429/502/503/504 with jittered backoff.
 * - The client secret is never logged.
 */
@Injectable()
export class InventoryPlatformClient {
  private readonly logger = new Logger(InventoryPlatformClient.name);
  private token: { value: string; expiresAt: number } | null = null;
  private tokenInFlight: Promise<string> | null = null;
  private http: HttpLike;

  constructor(private readonly cfg: InventoryPlatformConfig) {
    const instance: AxiosInstance = axios.create({
      baseURL: cfg.baseUrl,
      timeout: cfg.timeoutMs,
      validateStatus: () => true,
      maxRedirects: 0,
    });
    this.http = (c) => instance.request(c);
  }

  /** Test hook: replace the HTTP transport. */
  setTransport(http: HttpLike) {
    this.http = http;
    this.token = null;
  }

  get<T = any>(path: string, query?: Record<string, unknown>): Promise<T> {
    return this.request<T>('GET', path, undefined, { attempts: 3, query });
  }

  post<T = any>(path: string, body: unknown, opts: PlatformRequestOptions = {}): Promise<T> {
    return this.request<T>('POST', path, body, opts);
  }

  patch<T = any>(path: string, body: unknown, opts: PlatformRequestOptions = {}): Promise<T> {
    return this.request<T>('PATCH', path, body, opts);
  }

  /** Fetch all pages of a cursor-paginated list (stops at maxItems). */
  async list<T = any>(
    path: string,
    query: Record<string, unknown> = {},
    maxItems = 5000,
  ): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.get<{
        data: T[];
        page?: { nextCursor?: string | null; hasMore?: boolean };
      }>(path, {
        ...query,
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      out.push(...(page.data ?? []));
      cursor = page.page?.hasMore ? (page.page.nextCursor ?? undefined) : undefined;
    } while (cursor && out.length < maxItems);
    return out;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body: unknown,
    opts: PlatformRequestOptions & { query?: Record<string, unknown> },
  ): Promise<T> {
    const attempts = Math.max(1, opts.attempts ?? 3);
    const idempotencyKey = method === 'GET' ? undefined : (opts.idempotencyKey ?? randomUUID());
    const requestId = randomUUID();
    let refreshed = false;
    let lastError: PlatformError | null = null;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      let res: { status: number; data: any };
      try {
        const token = await this.getToken();
        res = await this.http({
          method,
          url: path,
          params: opts.query ? clean(opts.query) : undefined,
          data: body,
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Tenant-Id': this.cfg.tenantId,
            'X-Request-Id': requestId,
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            ...(opts.actorId != null ? { 'X-Actor-Id': String(opts.actorId) } : {}),
          },
        });
      } catch (e: any) {
        if (e instanceof PlatformError) {
          lastError = e;
        } else {
          const timeout = e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT';
          lastError = new PlatformError(
            0,
            timeout ? 'TIMEOUT' : 'NETWORK_ERROR',
            `Inventory platform unreachable: ${e?.code ?? e?.message ?? e}`,
          );
        }
        if (!lastError.transient || attempt === attempts) throw lastError;
        await sleep(backoff(attempt));
        continue;
      }

      if (res.status >= 200 && res.status < 300) return res.data as T;

      const err = toPlatformError(res.status, res.data);
      if (res.status === 401 && err.code === 'TOKEN_EXPIRED' && !refreshed) {
        refreshed = true;
        this.token = null;
        attempt--; // does not count as an attempt
        continue;
      }
      lastError = err;
      if (!RETRY_STATUSES.has(res.status) || attempt === attempts) throw err;
      this.logger.warn(
        `${method} ${path} -> ${res.status} ${err.code}, retry ${attempt}/${attempts - 1}`,
      );
      await sleep(backoff(attempt));
    }
    throw lastError ?? new PlatformError(0, 'NETWORK_ERROR', 'Inventory platform request failed');
  }

  private async getToken(): Promise<string> {
    const now = Date.now();
    if (this.token && this.token.expiresAt - 60_000 > now) return this.token.value;
    if (!this.tokenInFlight) {
      this.tokenInFlight = this.fetchToken().finally(() => {
        this.tokenInFlight = null;
      });
    }
    return this.tokenInFlight;
  }

  private async fetchToken(): Promise<string> {
    let res: { status: number; data: any };
    try {
      res = await this.http({
        method: 'POST',
        url: '/v1/oauth/token',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        data: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.cfg.clientId,
          client_secret: this.cfg.clientSecret,
        }).toString(),
      });
    } catch (e: any) {
      throw new PlatformError(
        0,
        'NETWORK_ERROR',
        `Inventory platform token endpoint unreachable: ${e?.code ?? e?.message ?? e}`,
      );
    }
    if (res.status !== 200 || !res.data?.access_token) {
      throw new PlatformError(
        res.status,
        'UNAUTHENTICATED',
        'Inventory platform rejected the client credentials',
      );
    }
    const ttlMs = Number(res.data.expires_in ?? 600) * 1000;
    // Refresh at the earlier of (expiry - 60s) or half the TTL for short tokens.
    const expiresAt = Date.now() + (ttlMs <= 120_000 ? ttlMs / 2 + 60_000 : ttlMs);
    this.token = { value: res.data.access_token, expiresAt };
    return this.token.value;
  }

  toJSON() {
    return { baseUrl: this.cfg.baseUrl, tenantId: this.cfg.tenantId };
  }
}

export function toPlatformError(status: number, data: any): PlatformError {
  const e = data?.error;
  if (e && typeof e.code === 'string') {
    return new PlatformError(status, e.code, e.message ?? e.code, e.details, e.requestId);
  }
  return new PlatformError(
    status,
    status >= 500 ? 'SERVICE_UNAVAILABLE' : 'UNKNOWN_ERROR',
    `Inventory platform HTTP ${status}`,
  );
}

function clean(q: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );
}

function backoff(attempt: number) {
  const base = Math.min(3_000, 200 * 2 ** (attempt - 1));
  return Math.floor(Math.random() * base) + 50;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
