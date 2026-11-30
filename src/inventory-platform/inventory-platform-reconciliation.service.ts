import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { InventoryPlatformConfig } from './inventory-platform.config';
import { InventoryPlatformOpsService } from './inventory-platform-ops.service';
import { InventoryPlatformReadModelService } from './inventory-platform-read-model.service';

/**
 * Background loop (single PM2 fork instance, see ecosystem.config.js):
 * - every INVENTORY_RECONCILE_INTERVAL_MS (default 60s): re-send journal ops whose lease expired (roll-forward);
 * - every 6 hours: rebuild product_variant_inventory from platform balances.
 * Disabled when INVENTORY_PROVIDER=legacy, NODE_ENV=test or INVENTORY_RECONCILE_INTERVAL_MS=0.
 */
@Injectable()
export class InventoryPlatformReconciliationService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(InventoryPlatformReconciliationService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastFull = 0;
  private static readonly FULL_EVERY_MS = 6 * 60 * 60 * 1000;

  constructor(
    private readonly cfg: InventoryPlatformConfig,
    private readonly ops: InventoryPlatformOpsService,
    private readonly readModel: InventoryPlatformReadModelService,
  ) {}

  onModuleInit() {
    if (!this.cfg.enabled || process.env.NODE_ENV === 'test' || this.cfg.reconcileIntervalMs <= 0)
      return;
    this.lastFull = Date.now(); // first full rebuild after 6h; run it manually after cutover (CLI verify)
    this.timer = setInterval(() => void this.tick(), this.cfg.reconcileIntervalMs);
    this.timer.unref?.();
    this.logger.log(`Inventory platform reconciliation every ${this.cfg.reconcileIntervalMs}ms`);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.ops.resumeStale();
      if (r.resumed || r.failed || r.flagged)
        this.logger.log(`Resumed inventory ops: ${JSON.stringify(r)}`);
      if (Date.now() - this.lastFull >= InventoryPlatformReconciliationService.FULL_EVERY_MS) {
        this.lastFull = Date.now();
        await this.readModel.refreshAll();
      }
    } catch (e) {
      this.logger.warn(`Inventory reconciliation tick failed: ${(e as Error)?.message ?? e}`);
    } finally {
      this.running = false;
    }
  }
}
