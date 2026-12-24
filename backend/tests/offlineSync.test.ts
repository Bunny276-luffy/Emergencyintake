import { createHash } from 'crypto';
import { OfflineSyncService } from '../src/services/OfflineSyncService';

describe('OfflineSync', () => {
  it('accepts valid item', () => {
    const svc = new OfflineSyncService();
    const payload = { hr: 80 };
    const item = { deviceId: 'd1', idempotencyKey: 'k1', payload, checksum: createHash('sha256').update(JSON.stringify(payload)).digest('hex'), type: 'VITALS' as const };
    const r = svc.replay(item);
    expect(r.accepted).toBe(true);
    expect(r.duplicate).toBe(false);
  });

  it('rejects checksum mismatch', () => {
    const svc = new OfflineSyncService();
    const payload = { hr: 80 };
    const item = { deviceId: 'd1', idempotencyKey: 'k2', payload, checksum: 'bad', type: 'VITALS' as const };
    const r = svc.replay(item);
    expect(r.accepted).toBe(false);
  });

  it('idempotent replay', () => {
    const svc = new OfflineSyncService();
    const payload = { hr: 80 };
    const item = { deviceId: 'd1', idempotencyKey: 'k3', payload, checksum: createHash('sha256').update(JSON.stringify(payload)).digest('hex'), type: 'VITALS' as const };
    svc.replay(item);
    const r2 = svc.replay(item);
    expect(r2.duplicate).toBe(true);
  });
});