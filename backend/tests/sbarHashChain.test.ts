import { SBARHandoffService } from '../src/services/SBARHandoffService';

describe('SBAR hash chain', () => {
  it('creates deterministic hash and verifies', () => {
    const svc = new SBARHandoffService();
    const p = svc.createPacket({
      id: 'p1',
      incidentId: 'inc1',
      situation: 'S',
      background: 'B',
      assessment: 'A',
      recommendation: 'R',
      paramedicId: 'pm1',
    });
    expect(p.hash).toHaveLength(64);
    expect(svc.verifyChain('p1')).toBe(true);
  });

  it('dual sign-off and chain integrity', () => {
    const svc = new SBARHandoffService();
    svc.createPacket({ id: 'p2', incidentId: 'inc2', situation: 'S', background: 'B', assessment: 'A', recommendation: 'R', paramedicId: 'pm1' });
    svc.paramedicSign('p2', 'pm1');
    svc.erSign('p2', 'er1');
    const p = svc.getPacket('p2')!;
    expect(p.paramedicSignedAt).toBeDefined();
    expect(p.erSignedAt).toBeDefined();
    expect(svc.verifyChain('p2')).toBe(true);
  });

  it('er sign requires paramedic sign', () => {
    const svc = new SBARHandoffService();
    svc.createPacket({ id: 'p3', incidentId: 'inc3', situation: 'S', background: 'B', assessment: 'A', recommendation: 'R', paramedicId: 'pm1' });
    expect(() => svc.erSign('p3', 'er1')).toThrow();
  });
});