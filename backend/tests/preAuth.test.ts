import { PreAuthService } from '../src/services/PreAuthService';

describe('PreAuth', () => {
  it('PM_RAHAT pre-clear with limit', () => {
    const svc = new PreAuthService();
    const r = svc.preClear({ incidentId: 'i1', patientId: 'pt1', scheme: 'PM_RAHAT', amountInr: 100000 });
    expect(r.status).toBe('PRE_CLEARED');
    expect(r.erPrepChecklist).toContain('Cath Lab');
  });

  it('PM_RAHAT not eligible over limit', () => {
    const svc = new PreAuthService();
    const r = svc.preClear({ incidentId: 'i2', patientId: 'pt2', scheme: 'PM_RAHAT', amountInr: 200000 });
    expect(r.status).toBe('NOT_ELIGIBLE');
  });

  it('ABHA and AAROGYASRI checklists', () => {
    const svc = new PreAuthService();
    const a = svc.preClear({ incidentId: 'i3', patientId: 'pt3', scheme: 'ABHA' });
    expect(a.erPrepChecklist).toContain('Stroke CT');
    const b = svc.preClear({ incidentId: 'i4', patientId: 'pt4', scheme: 'AAROGYASRI' });
    expect(b.erPrepChecklist).toContain('Cath Lab');
  });
});