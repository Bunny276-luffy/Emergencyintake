import request from 'supertest';
import { createHash } from 'crypto';
import { app } from '../src/server/app';
import { generateToken } from '../src/middleware/authHandler';
import { clinicalSafetyService } from '../src/services/ClinicalSafetyService';
import { incidentRepository } from '../src/repositories/IncidentRepository';
import { ambulanceRepository } from '../src/repositories/AmbulanceRepository';
import { hospitalRepository } from '../src/repositories/HospitalRepository';
import { reservationRepository } from '../src/repositories/ReservationRepository';
import { dispatchSummaryService } from '../src/services/DispatchSummaryService';
import { webSocketManager } from '../src/server/websocket';
import { AuthorizationService } from '../src/services/AuthorizationService';

describe('Full-Stack Contract Audit & Golden-Hour Routes Regression', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('ClinicalSafetyService maps camelCase input to ML snake_case /clinical/score and parses snake_case response', async () => {
    const mockFetch = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        news2_score: 13,
        news2_total: 13,
        shock_index: 1.75,
        safety_floor: true,
        severity_class: 'CRITICAL',
        als_required: true,
        esi: 'ESI-1',
        conformal_set: ['CRITICAL'],
        calibrated: true,
      }),
    } as any);

    const inc = await incidentRepository.create({
      emergencyType: 'TRAUMA',
      location: { latitude: 12.9716, longitude: 77.5946 },
      description: 'Snake case contract regression test',
    });

    const result = await clinicalSafetyService.score(
      {
        incidentId: inc.id,
        heartRate: 140,
        respiratoryRate: 30,
        spo2: 86,
        systolicBp: 80,
        diastolicBp: 50,
        temperatureCelsius: 37.2,
        gcs: 10,
        conscious: 'RESPONSIVE_TO_PAIN',
        oxygenSupplemented: true,
        age: 42,
        incidentType: 'ACCIDENT',
      },
      { source: 'PARAMEDIC', persist: false }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toContain('/clinical/score');
    const sentBody = JSON.parse((init as any).body);
    expect(sentBody.heart_rate).toBe(140);
    expect(sentBody.respiratory_rate).toBe(30);
    expect(sentBody.systolic_bp).toBe(80);
    expect(sentBody.diastolic_bp).toBe(50);
    expect(sentBody.supplemental_o2).toBe(true);
    expect(sentBody.acvpu).toBe('P');
    expect(result.mlReachable).toBe(true);
    expect(result.news2).toBeGreaterThanOrEqual(13);
    expect(result.floorTier).toBe('CRITICAL');
    expect(result.alsRequired).toBe(true);
  });

  it('rejects unauthenticated access to protected Golden-Hour mutation routes with 401', async () => {
    const endpoints = [
      '/api/clinical/score',
      '/api/bed-holds/BH-1/confirm',
      '/api/bed-holds/BH-1/divert',
      '/api/preauth',
      '/api/sbar',
      '/api/sbar/SB-1/verify',
      '/api/offline-sync',
    ];

    for (const ep of endpoints) {
      const res = await request(app).post(ep).send({});
      expect(res.status).toBe(401);
    }
  });

  it('enforces role restrictions on Golden-Hour routes (403 for unauthorized roles)', async () => {
    const driverToken = generateToken({ id: 'AMB-001', role: 'AMBULANCE_DRIVER' });
    const hospitalToken = generateToken({ id: 'HOSP-001', role: 'HOSPITAL' });

    const r1 = await request(app)
      .post('/api/clinical/score')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ incidentId: 'INC-1', heartRate: 80, respiratoryRate: 16, spo2: 98, systolicBp: 120 });
    expect(r1.status).toBe(403);

    const r2 = await request(app)
      .post('/api/sbar')
      .set('Authorization', `Bearer ${hospitalToken}`)
      .send({ incidentId: 'INC-1', content: 'handoff' });
    expect(r2.status).toBe(403);

    const r3 = await request(app)
      .post('/api/bed-holds/BH-1/confirm')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({});
    expect(r3.status).toBe(403);
  });

  it('supports preauth, SBAR create/verify, and idempotent offline-sync via mounted REST endpoints', async () => {
    jest.spyOn(AuthorizationService, 'canAccessIncident').mockResolvedValue(true);
    const paramToken = generateToken({ id: 'PARA-001', role: 'PARAMEDIC' });
    const hospToken = generateToken({ id: 'HOSP-001', role: 'HOSPITAL' });

    const preauthRes = await request(app)
      .post('/api/preauth')
      .set('Authorization', `Bearer ${paramToken}`)
      .send({ type: 'PM_RAHAT', incidentId: 'INC-REG-1', amount: 150000 });
    expect(preauthRes.status).toBe(200);
    expect(preauthRes.body.data.status).toBe('PRE_CLEARED');

    const sbarRes = await request(app)
      .post('/api/sbar')
      .set('Authorization', `Bearer ${paramToken}`)
      .send({ incidentId: 'INC-REG-1', content: 'RTA polytrauma, SpO2 88%, BP 84/52' });
    expect(sbarRes.status).toBe(201);
    const { id: sbarId, sha256 } = sbarRes.body.data;
    expect(sha256).toHaveLength(64);

    const badVerify = await request(app)
      .post(`/api/sbar/${sbarId}/verify`)
      .set('Authorization', `Bearer ${hospToken}`)
      .send({ hash: 'deadbeef' });
    expect(badVerify.status).toBe(200);
    expect(badVerify.body.data.valid).toBe(false);

    const okVerify = await request(app)
      .post(`/api/sbar/${sbarId}/verify`)
      .set('Authorization', `Bearer ${hospToken}`)
      .send({ hash: sha256 });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.valid).toBe(true);
    expect(okVerify.body.data.packet.erSignedAt).toBeTruthy();

    const payload = { hr: 118, spo2: 91 };
    const checksum = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    const syncRes1 = await request(app)
      .post('/api/offline-sync')
      .set('Authorization', `Bearer ${paramToken}`)
      .send({ entries: [{ deviceId: 'DEV-1', idempotencyKey: 'KEY-REG-1', payload, checksum, type: 'VITALS' }] });
    expect(syncRes1.status).toBe(200);
    expect(syncRes1.body.data.results[0]).toMatchObject({ accepted: true, duplicate: false });

    const syncRes2 = await request(app)
      .post('/api/offline-sync')
      .set('Authorization', `Bearer ${paramToken}`)
      .send({ entries: [{ deviceId: 'DEV-1', idempotencyKey: 'KEY-REG-1', payload, checksum, type: 'VITALS' }] });
    expect(syncRes2.status).toBe(200);
    expect(syncRes2.body.data.results[0]).toMatchObject({ accepted: true, duplicate: true });
  });

  it('rejects hospital AI summary request when URL hospitalId does not match caller ownership', async () => {
    jest.spyOn(AuthorizationService, 'canAccessHospital').mockResolvedValue(false);
    const hospToken = generateToken({ id: 'HOSP-001', role: 'HOSPITAL' });

    const res = await request(app)
      .get('/api/hospital/HOSP-OTHER/incident/INC-1/ai-summary')
      .set('Authorization', `Bearer ${hospToken}`);
    expect(res.status).toBe(403);
  });

  it('builds enriched SOS dispatch summary with ambulance reg, callsign, hospital, bedHold, outbound alert, and polyline', async () => {
    const alertSpy = jest.spyOn(webSocketManager, 'broadcastAmbulanceAlert').mockImplementation(() => {});
    const hosp = await hospitalRepository.create({
      name: 'Summary Trauma Hospital',
      location: { latitude: 12.9616, longitude: 77.5746, address: 'K.R. Road, Bengaluru' },
      contactNumber: '+91-8000000001',
      capacity: { totalBeds: 100, availableICUBeds: 5, availableEmergencyBeds: 10, availableVentilators: 4, traumaCenterLevel: 1, acceptingPatients: true },
      specialties: ['Trauma', 'Cath Lab'],
    });
    const amb = await ambulanceRepository.create({
      vehicleNumber: 'KA-01-SUM-9901',
      driverName: 'Test Driver',
      driverPhone: '+91-9000000001',
      fleetTier: 'ALS',
      status: 'ASSIGNED',
      currentLocation: { latitude: 12.975, longitude: 77.6 },
    });
    const inc = await incidentRepository.create({
      emergencyType: 'ACCIDENT',
      location: { latitude: 12.9716, longitude: 77.5946, address: 'MG Road' },
      description: 'Dispatch summary test',
      assignedAmbulanceId: amb.id,
      destinationHospitalId: hosp.id,
    });
    const { hold } = await reservationRepository.createWithHold({
      incidentId: inc.id,
      hospitalId: hosp.id,
      bedType: 'ICU',
    });

    const summary = await dispatchSummaryService.buildSummary(inc.id, { recordAlert: true });
    expect(summary).not.toBeNull();
    expect(summary!.assignedAmbulance?.vehicleNumber).toBe('KA-01-SUM-9901');
    expect(summary!.assignedAmbulance?.callsign).toContain('ALS');
    expect(summary!.assignedAmbulance?.etaMinutes).toBeGreaterThanOrEqual(1);
    expect(summary!.destinationHospital?.name).toBe('Summary Trauma Hospital');
    expect(summary!.destinationHospital?.address).toContain('K.R. Road');
    expect(summary!.bedHold?.id).toBe(hold.id);
    expect(summary!.outboundAlert?.channel).toBe('SOCKET_IO + AUDIT_LOG');
    expect(summary!.route?.polyline.length).toBeGreaterThanOrEqual(2);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });
});
