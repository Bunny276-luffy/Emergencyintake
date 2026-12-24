import request from 'supertest';
import { app } from '../src/server/app';
import { prisma, dbService } from '../src/config/database';
import { MLService } from '../src/services/MLService';
import { auditService } from '../src/services/AuditService';
import { autoDispatchService } from '../src/services/AutoDispatchService';
import { incidentRepository } from '../src/repositories/IncidentRepository';
import { ambulanceRepository } from '../src/repositories/AmbulanceRepository';
import { dispatchService } from '../src/services/DispatchService';
import { paramedicService } from '../src/services/ParamedicService';

describe('Reliability Regression Suite: Idempotency & Prediction Tracking', () => {
  const testRunId = `rel_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const createdIncidentIds: string[] = [];
  const createdAmbulanceIds: string[] = [];

  beforeAll(async () => {
    process.env.DISABLE_AUTO_DISPATCH = 'true';
    if (!dbService.isDbConnected()) {
      await dbService.checkDatabaseHealth();
    }
  }, 30000);

  afterAll(async () => {
    // 1. Await all pending operations
    await MLService.waitForPendingPredictions();
    await autoDispatchService.waitForPendingDispatches();
    await auditService.waitForPendingWrites();

    // 2. Safe cleanup of created test entities
    if (createdIncidentIds.length > 0 && dbService.isDbConnected()) {
      try {
        await prisma.mLETAPrediction.deleteMany({ where: { incidentId: { in: createdIncidentIds } } });
        await prisma.mLTriagePrediction.deleteMany({ where: { incidentId: { in: createdIncidentIds } } });
        await prisma.paramedicReport.deleteMany({ where: { incidentId: { in: createdIncidentIds } } });
        await prisma.patient.deleteMany({ where: { incidentId: { in: createdIncidentIds } } });
        await prisma.emergencyIncident.deleteMany({ where: { id: { in: createdIncidentIds } } });
      } catch {}
    }

    if (createdAmbulanceIds.length > 0 && dbService.isDbConnected()) {
      try {
        await prisma.mLETAPrediction.deleteMany({ where: { ambulanceId: { in: createdAmbulanceIds } } });
        await prisma.ambulance.deleteMany({ where: { id: { in: createdAmbulanceIds } } });
      } catch {}
    }
  });

  afterEach(async () => {
    await MLService.waitForPendingPredictions();
    await autoDispatchService.waitForPendingDispatches();
    await auditService.waitForPendingWrites();
  });

  describe('1. Idempotency Concurrency & Conflict Protection', () => {
    it('concurrent identical SOS requests resolve to single incident with zero database constraint dumps', async () => {
      const idempotencyKey = `concur_sos_${testRunId}`;
      const payload = {
        emergencyType: 'CARDIAC',
        location: { latitude: 12.92, longitude: 77.61, address: 'Test Junction' },
        description: 'Severe chest pain reported',
        idempotencyKey,
      };

      const requests = Array.from({ length: 6 }, () =>
        request(app).post('/api/public/sos').send(payload)
      );

      const responses = await Promise.all(requests);
      expect(responses.length).toBe(6);

      const ids = new Set<string>();
      responses.forEach((res) => {
        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        const id = res.body.data.incident.id;
        ids.add(id);
        createdIncidentIds.push(id);
      });

      // Exactly 1 unique incident created
      expect(ids.size).toBe(1);

      if (dbService.isDbConnected()) {
        const count = await prisma.emergencyIncident.count({ where: { idempotencyKey } });
        expect(count).toBe(1);
      }
    });

    it('conflicting payload on duplicate idempotencyKey returns 409 Conflict', async () => {
      const idempotencyKey = `conflict_sos_${testRunId}`;
      const initialPayload = {
        emergencyType: 'TRAUMA',
        location: { latitude: 12.95, longitude: 77.58 },
        description: 'Blunt force trauma',
        idempotencyKey,
      };

      const firstRes = await request(app).post('/api/public/sos').send(initialPayload);
      expect(firstRes.status).toBe(201);
      createdIncidentIds.push(firstRes.body.data.incident.id);

      // Reused key with different emergency type
      const secondRes = await request(app).post('/api/public/sos').send({
        ...initialPayload,
        emergencyType: 'FIRE',
      });

      expect(secondRes.status).toBe(409);
      expect(secondRes.body.success).toBe(false);
      expect(secondRes.body.error.message).toMatch(/Idempotency key reused with different payload/i);
    });
  });

  describe('2. Prediction Persistence Tracking and Cleanup', () => {
    it('MLService tracks pending prediction and settles when awaited', async () => {
      let resolved = false;
      const testPromise = new Promise<void>((resolve) => {
        setTimeout(() => {
          resolved = true;
          resolve();
        }, 50);
      });

      MLService.trackPrediction(testPromise);
      expect(MLService.getPendingPredictionCount()).toBeGreaterThan(0);

      await MLService.waitForPendingPredictions();
      expect(resolved).toBe(true);
      expect(MLService.getPendingPredictionCount()).toBe(0);
    });

    it('persisting ETA prediction against non-existent incident safely skips without foreign-key crash', async () => {
      const nonExistentIncidentId = `non_existent_inc_${testRunId}`;
      const amb = await ambulanceRepository.create({
        vehicleNumber: `AMB-TEST-${testRunId}`,
        driverName: 'Test Driver',
        driverPhone: '+919999999999',
        status: 'AVAILABLE',
      });
      createdAmbulanceIds.push(amb.id);

      // Call persistETAPrediction directly on non-existent incident
      const persistFn = (dispatchService as any).persistETAPrediction.bind(dispatchService);
      await expect(
        persistFn(nonExistentIncidentId, amb.id, {
          predicted_eta_minutes: 10,
          prediction_interval: { lower: 5, upper: 15 },
          model_version: 'eta-v1',
        })
      ).resolves.not.toThrow();

      // Verify no orphan predictions were written
      if (dbService.isDbConnected()) {
        const count = await prisma.mLETAPrediction.count({ where: { incidentId: nonExistentIncidentId } });
        expect(count).toBe(0);
      }
    });

    it('persisting triage prediction against non-existent incident safely skips without foreign-key crash', async () => {
      const nonExistentIncidentId = `non_existent_inc_${testRunId}`;

      const persistFn = (paramedicService as any).persistTriagePrediction.bind(paramedicService);
      await expect(
        persistFn(nonExistentIncidentId, {
          model_version: 'triage-v1',
          severity_class: 'HIGH',
          confidence: 0.9,
          safety_escalation: false,
          top_factors: ['Low SpO2'],
        })
      ).resolves.not.toThrow();

      if (dbService.isDbConnected()) {
        const count = await prisma.mLTriagePrediction.count({ where: { incidentId: nonExistentIncidentId } });
        expect(count).toBe(0);
      }
    });
  });
});

