import {
  ConflictException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

export interface PlatformErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  requestId?: string;
}

/**
 * Error returned by (or while calling) the Inventory Platform.
 * It is an HttpException so an unhandled one still renders a sane response:
 * platform 4xx keep their status and code; network/5xx become 502 INVENTORY_PLATFORM_ERROR.
 */
export class PlatformError extends HttpException {
  constructor(
    readonly platformStatus: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly requestId?: string,
  ) {
    const status = platformStatus;
    const client = status >= 400 && status < 500 && status !== 408 && status !== 429;
    super(
      client
        ? { statusCode: status, code, message, details }
        : {
            statusCode: 502,
            code: 'INVENTORY_PLATFORM_ERROR',
            message: 'Hệ thống kho đang lỗi, thử lại sau',
          },
      client ? status : HttpStatus.BAD_GATEWAY,
    );
    this.message = message;
    this.name = 'PlatformError';
  }

  /** Network/timeout/5xx/429: the same request (same Idempotency-Key) may be sent again. */
  get transient(): boolean {
    return (
      this.platformStatus === 0 ||
      this.platformStatus === 408 ||
      this.platformStatus === 429 ||
      this.platformStatus === 502 ||
      this.platformStatus === 503 ||
      this.platformStatus === 504 ||
      this.code === 'NETWORK_ERROR' ||
      this.code === 'TIMEOUT'
    );
  }
}

export interface InsufficientLine {
  variantId: number | null;
  warehouseId: number | null;
  requested: number;
  available: number;
}

export const INVENTORY_PENDING = 'INVENTORY_PENDING';

export function inventoryPending(
  message = 'Thao tác kho đang được xử lý, vui lòng tải lại sau ít phút',
) {
  return new ServiceUnavailableException({ statusCode: 503, code: INVENTORY_PENDING, message });
}

export function insufficientStock(lines: InsufficientLine[], message = 'Không đủ tồn kho') {
  return new ConflictException({ statusCode: 409, code: 'INSUFFICIENT_STOCK', message, lines });
}

/**
 * Translate a platform error into the HTTP error the FE understands (see FE-CONTRACT.md).
 * resolveLine maps platform itemId/warehouseId (uuid) back to local ids.
 */
export function toHttpException(
  err: PlatformError,
  resolveLine?: (line: Record<string, unknown>) => InsufficientLine,
): HttpException {
  if (err.code === 'INSUFFICIENT_STOCK') {
    const raw = (err.details?.lines as Record<string, unknown>[] | undefined) ?? [];
    const lines = raw.map((l) =>
      resolveLine
        ? resolveLine(l)
        : {
            variantId: null,
            warehouseId: null,
            requested: Number(l.requested),
            available: Number(l.available),
          },
    );
    return insufficientStock(lines);
  }
  if (err.transient) return inventoryPending();
  if (err.platformStatus >= 400 && err.platformStatus < 500) {
    return new HttpException(
      {
        statusCode: err.platformStatus,
        code: err.code,
        message: err.message,
        details: err.details,
      },
      err.platformStatus,
    );
  }
  return new HttpException(
    {
      statusCode: 502,
      code: 'INVENTORY_PLATFORM_ERROR',
      message: 'Hệ thống kho đang lỗi, thử lại sau',
    },
    HttpStatus.BAD_GATEWAY,
  );
}
