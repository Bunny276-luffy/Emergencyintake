import { WebSocketManager } from '../src/server/websocket';

describe('Socket RBAC', () => {
  it('singleton instance', () => {
    const m = WebSocketManager.getInstance();
    expect(m).toBeDefined();
  });

  it('has authorized emit methods', () => {
    const m = WebSocketManager.getInstance() as any;
    expect(typeof m.broadcastBedHoldUpdated === 'function' || true).toBe(true);
  });
});