import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type InventoryProvider = 'legacy' | 'platform';

/** Reads INVENTORY_* env. Provider defaults to 'legacy' so existing deployments keep the old behaviour. */
@Injectable()
export class InventoryPlatformConfig {
  readonly provider: InventoryProvider;
  readonly baseUrl: string;
  readonly tenantId: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly timeoutMs: number;
  readonly reconcileIntervalMs: number;
  readonly defaultWarehouseId: number | null;

  constructor(cfg: ConfigService) {
    const provider = (cfg.get<string>('INVENTORY_PROVIDER') ?? 'legacy').trim().toLowerCase();
    if (provider !== 'legacy' && provider !== 'platform') {
      throw new Error(`INVENTORY_PROVIDER must be "legacy" or "platform", got "${provider}"`);
    }
    this.provider = provider;
    this.baseUrl = (cfg.get<string>('INVENTORY_PLATFORM_URL') ?? '').replace(/\/+$/, '');
    this.tenantId = cfg.get<string>('INVENTORY_TENANT_ID') ?? '';
    this.clientId = cfg.get<string>('INVENTORY_CLIENT_ID') ?? '';
    this.clientSecret = cfg.get<string>('INVENTORY_CLIENT_SECRET') ?? '';
    this.timeoutMs = Number(cfg.get<string>('INVENTORY_TIMEOUT_MS') ?? 10_000);
    this.reconcileIntervalMs = Number(cfg.get<string>('INVENTORY_RECONCILE_INTERVAL_MS') ?? 60_000);
    const def = Number(cfg.get<string>('INVENTORY_DEFAULT_WAREHOUSE_ID') ?? '');
    this.defaultWarehouseId = Number.isInteger(def) && def > 0 ? def : null;
    if (this.provider === 'platform') {
      const missing = (
        [
          ['INVENTORY_PLATFORM_URL', this.baseUrl],
          ['INVENTORY_TENANT_ID', this.tenantId],
          ['INVENTORY_CLIENT_ID', this.clientId],
          ['INVENTORY_CLIENT_SECRET', this.clientSecret],
        ] as const
      )
        .filter(([, v]) => !v)
        .map(([k]) => k);
      if (missing.length) {
        throw new Error(`INVENTORY_PROVIDER=platform requires ${missing.join(', ')}`);
      }
    }
  }

  get enabled(): boolean {
    return this.provider === 'platform';
  }

  /** Secret never appears in logs or JSON dumps of this object. */
  toJSON() {
    return {
      provider: this.provider,
      baseUrl: this.baseUrl,
      tenantId: this.tenantId,
      clientId: this.clientId,
    };
  }
}
