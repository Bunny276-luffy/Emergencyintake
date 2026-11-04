import request from 'supertest';
import { app } from '../src/server/app';
import { prisma, dbService } from '../src/config/database';
import { auditService } from '../src/services/AuditService';
import { autoDispatchService } from '../src/services/AutoDispatchService';
import { MLService } from '../src/services/MLService';

describe('Public SOS API Idempotency and Concurrency', () => {
  const originalEnv = process.env.DISABLE_AUTO_DISPATCH;
  const testRunId = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const createdIncidentIds: string[] = [];

  beforeAll(async () => {
    process.env.DISABLE_AUTO_DISPATCH = 'true';
    if (!dbService.isDbConnected()) {
      await dbService.checkDatabaseHealth();
    }
  });

  afterAll(async () => {
    if (originalEnv !== undefined) {
      process.env.DISABLE_AUTO_DISPATCH = originalEnv;
    } else {
      delete process.env.DISABLE_AUTO_DISPATCH;
    }

    await MLService.waitForPendingPredictions();
    await autoDispatchService.waitForPendingDispatches();
    await auditService.waitForPendingWrites();

    if (createdIncidentIds.length > 0 && dbService.isDbConnected()) {
      try {
        await prisma.emergencyIncident.deleteMany({
          where: { id: { in: createdIncidentIds } },
        });
      } catch {
        // Safe cleanup
      }
    }

    await prisma.$disconnect();
  });

  afterEach(async () => {
    await MLService.waitForPendingPredictions();
    await autoDispatchService.waitForPendingDispatches();
    await auditService.waitForPendingWrites();
  });

  const validPayload = {
    emergencyType: 'ACCIDENT',
    location: {
      latitude: 12.9716,
      longitude: 77.5946,
      address: 'Test Address',
    },
    description: 'Test accident',
  };

  it('valid SOS creates one Incident', async () => {
    const idempotencyKey = `sos_key1_${testRunId}`;
    const res = await request(app)
      .post('/api/public/sos')
      .send({ ...validPayload, idempotencyKey });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.incident).toBeDefined();

    const incidentId = res.body.data.incident.id;
    createdIncidentIds.push(incidentId);

    if (dbService.isDbConnected()) {
      const count = await prisma.emergencyIncident.count({ where: { idempotencyKey } });
      expect(count).toBe(1);
    }
  });

  it('same idempotencyKey repeated returns same Incident and no duplicates', async () => {
    const idempotencyKey = `sos_key2_${testRunId}`;
    const res1 = await request(app)
      .post('/api/public/sos')
      .send({ ...validPayload, idempotencyKey });

    expect(res1.status).toBe(201);
    const incidentId = res1.body.data.incident.id;
    createdIncidentIds.push(incidentId);

    const res2 = await request(app)
      .post('/api/public/sos')
      .send({ ...validPayload, idempotencyKey });

    expect(res2.status).toBe(201);
    expect(res2.body.data.incident.id).toBe(incidentId);

    if (dbService.isDbConnected()) {
      const count = await prisma.emergencyIncident.count({ where: { idempotencyKey } });
      expect(count).toBe(1);
    }
  });

  it('same idempotencyKey with materially different payload returns 409 Conflict', async () => {
    const idempotencyKey = `sos_key3_${testRunId}`;
    const res1 = await request(app)
      .post('/api/public/sos')
      .send({ ...validPayload, idempotencyKey });

    expect(res1.status).toBe(201);
    if (res1.body?.data?.incident?.id) {
      createdIncidentIds.push(res1.body.data.incident.id);
    }

    const res2 = await request(app)
      .post('/api/public/sos')
      .send({ ...validPayload, emergencyType: 'FIRE', idempotencyKey });

    expect(res2.status).toBe(409);
    expect(res2.body.success).toBe(false);

    if (dbService.isDbConnected()) {
      const count = await prisma.emergencyIncident.count({ where: { idempotencyKey } });
      expect(count).toBe(1);
    }
  });

  it('malformed request returns 400', async () => {
    const res = await request(app)
      .post('/api/public/sos')
      .send({ emergencyType: 'ACCIDENT' }); // missing location and description

    expect(res.status).toBe(400);
  });

  it('concurrent identical requests create exactly one Incident', async () => {
    const idempotencyKey = `sos_concurrent_${testRunId}`;
    const promises = [];

    for (let i = 0; i < 5; i++) {
      promises.push(
        request(app)
          .post('/api/public/sos')
          .send({ ...validPayload, idempotencyKey })
      );
    }

    const responses = await Promise.all(promises);

    let createdCount = 0;
    let conflictCount = 0;

    const incidentIds = new Set<string>();
    responses.forEach((res) => {
      if (res.status === 201) {
        createdCount++;
        const id = res.body?.data?.incident?.id;
        if (id) {
          incidentIds.add(id);
          createdIncidentIds.push(id);
        }
      } else {
        conflictCount++;
      }
    });

    // All should be 201s because they all return the identical existing (or new) incident
    expect(createdCount).toBe(5);
    expect(incidentIds.size).toBe(1); // All requests returned the EXACT SAME incident ID

    if (dbService.isDbConnected()) {
      const count = await prisma.emergencyIncident.count({ where: { idempotencyKey } });
      expect(count).toBe(1);
    }
  });
});
