import { createHash } from 'crypto';
import { logger } from '../utils/logger';

export interface OutboxItem {
  deviceId: string;
  idempotencyKey: string;
  payload: any;
  checksum: string;
  type: 'VITALS' | 'GPS' | 'SBAR';
}

export interface SyncResult {
  accepted: boolean;
  duplicate: boolean;
  reason?: string;
}

export class OfflineSyncService {
  private seen: Set<string> = new Set();
  private store: Map<string, any> = new Map();

  private keyOf(item: OutboxItem): string {
    return `${item.deviceId}:${item.idempotencyKey}`;
  }

  private computeChecksum(payload: any): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  public replay(item: OutboxItem): SyncResult {
    const k = this.keyOf(item);
    const expected = this.computeChecksum(item.payload);
    if (item.checksum !== expected) {
      logger.warn(`[OFFLINE_SYNC] checksum mismatch ${k}`);
      return { accepted: false, duplicate: false, reason: 'CHECKSUM_MISMATCH' };
    }
    if (this.seen.has(k)) {
      return { accepted: true, duplicate: true };
    }
    this.seen.add(k);
    this.store.set(k, item.payload);
    logger.info(`[OFFLINE_SYNC] accepted ${k}`);
    return { accepted: true, duplicate: false };
  }

  public has(k: string): boolean {
    return this.seen.has(k);
  }

  public get(key: string): any {
    return this.store.get(key);
  }
}

export const offlineSyncService = new OfflineSyncService();