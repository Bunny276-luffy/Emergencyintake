import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server/app';
import { prisma, dbService } from '../src/config/database';
import { config } from '../src/config';

describe('Citizen Auth, Session Hardening & Cross-User Privacy Isolation', () => {
  const ts = Date.now();
  const citizenAEmail = `cit_a_${ts}@example.com`;
  const citizenBEmail = `cit_b_${ts}@example.com`;
  const staffUsername = `staff_hosp_${ts}`;
  const strongPassword = 'SafePassword123';

  const createdUserIds: string[] = [];
  const createdIncidentIds: string[] = [];
  const touchedAmbulanceIds: string[] = [];

  let citizenAToken = '';
  let citizenARefresh = '';
  let citizenBToken = '';
  let incidentAId = '';

  const adminToken = jwt.sign({ id: 'ADMIN-TEST-SUITE', role: 'ADMIN', typ: 'access' }, config.jwtSecret, {
    expiresIn: '1h',
  });

  beforeAll(async () => {
    await dbService.checkDatabaseHealth();
  });

  afterAll(async () => {
    for (const ambId of touchedAmbulanceIds) {
      await prisma.ambulance
        .update({
          where: { id: ambId },
          data: { status: 'AVAILABLE', currentIncidentId: null, destinationHospitalId: null },
        })
        .catch(() => {});
    }
    if (createdIncidentIds.length > 0) {
      await prisma.emergencyIncident.deleteMany({ where: { id: { in: createdIncidentIds } } }).catch(() => {});
      await prisma.auditLogEntry.deleteMany({ where: { incidentId: { in: createdIncidentIds } } }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
  });

  it('rejects weak citizen password without letters/numbers or <8 chars', async () => {
    const res = await request(app).post('/api/auth/register').send({
      role: 'CITIZEN',
      fullName: 'Weak Pass Citizen',
      email: `weak_${ts}@example.com`,
      password: 'onlyletters',
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('registers Citizen A as immediately active with JWT access + refresh tokens and hides passwordHash', async () => {
    const res = await request(app).post('/api/auth/register').send({
      role: 'CITIZEN',
      fullName: 'Ananya Rao',
      email: citizenAEmail,
      phone: '+919876500111',
      bloodGroup: 'O+',
      abhaId: '91-1234-5678-9012',
      password: strongPassword,
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.user.role).toBe('CITIZEN');
    expect(res.body.user.isActive).toBe(true);
    expect(res.body.user.passwordHash).toBeUndefined();

    citizenAToken = res.body.token;
    citizenARefresh = res.body.refreshToken;
    createdUserIds.push(res.body.user.id);
  });

  it('rejects duplicate citizen email with 409', async () => {
    const res = await request(app).post('/api/auth/register').send({
      role: 'CITIZEN',
      fullName: 'Duplicate Ananya',
      email: citizenAEmail,
      password: strongPassword,
    });
    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
  });

  it('supports login by email, GET /api/auth/me, token refresh, and rejects refresh token on API routes', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      username: citizenAEmail,
      password: strongPassword,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeDefined();
    expect(loginRes.body.refreshToken).toBeDefined();

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${citizenAToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(citizenAEmail);
    expect(meRes.body.user.passwordHash).toBeUndefined();

    const blockedRefresh = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${citizenARefresh}`);
    expect(blockedRefresh.status).toBe(401);

    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: citizenARefresh });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.token).toBeDefined();
    expect(refreshRes.body.refreshToken).toBeDefined();
  });

  it('links SOS to authenticated Citizen A, isolates private view from Citizen B (403), and redacts public view', async () => {
    const regB = await request(app).post('/api/auth/register').send({
      role: 'CITIZEN',
      fullName: 'Karthik Nair',
      email: citizenBEmail,
      phone: '+919876500222',
      password: strongPassword,
    });
    expect(regB.status).toBe(201);
    citizenBToken = regB.body.token;
    createdUserIds.push(regB.body.user.id);

    const prevDisable = process.env.DISABLE_AUTO_DISPATCH;
    process.env.DISABLE_AUTO_DISPATCH = 'false';
    const sosRes = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${citizenAToken}`)
      .send({
        emergencyType: 'ACCIDENT',
        location: { latitude: 17.4948, longitude: 78.3996, address: 'Kukatpally Auth Test' },
        description: 'Automated ownership isolation test crash',
        reporterContact: '+919876500111',
      });
    process.env.DISABLE_AUTO_DISPATCH = prevDisable;

    expect(sosRes.status).toBe(201);
    incidentAId = sosRes.body.data.incident.id;
    createdIncidentIds.push(incidentAId);
    if (sosRes.body.data.incident.assignedAmbulanceId) {
      touchedAmbulanceIds.push(sosRes.body.data.incident.assignedAmbulanceId);
    }

    // Citizen A sees own incident in history and detail
    const listA = await request(app)
      .get('/api/citizen/sos')
      .set('Authorization', `Bearer ${citizenAToken}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data.some((i: any) => i.id === incidentAId)).toBe(true);

    const detailA = await request(app)
      .get(`/api/citizen/sos/${incidentAId}`)
      .set('Authorization', `Bearer ${citizenAToken}`);
    expect(detailA.status).toBe(200);
    expect(detailA.body.data.reporterContact).toBe('+919876500111');

    // Citizen B gets 403 Forbidden trying to read Citizen A's full incident
    const detailB = await request(app)
      .get(`/api/citizen/sos/${incidentAId}`)
      .set('Authorization', `Bearer ${citizenBToken}`);
    expect(detailB.status).toBe(403);

    // Public unauthenticated view redacts personal contact PII
    const pubRes = await request(app).get(`/api/public/incident/${incidentAId}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.reporterContact).toBeUndefined();
  });

  it('supports searchable real EMS unit lookup, pending staff registration, and admin activation -> login', async () => {
    const unitsRes = await request(app).get('/api/auth/units?q=Apollo&type=hospital');
    expect(unitsRes.status).toBe(200);
    expect(Array.isArray(unitsRes.body.data)).toBe(true);
    const chosenHospitalId = unitsRes.body.data[0]?.id;

    const regRes = await request(app).post('/api/auth/register').send({
      role: 'HOSPITAL',
      username: staffUsername,
      fullName: 'Dr. Priya Menon',
      email: `priya_${ts}@hospital.test`,
      phone: '+919876500333',
      hospitalId: chosenHospitalId,
      password: strongPassword,
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.isActive).toBe(false);
    expect(regRes.body.token).toBeUndefined();
    createdUserIds.push(regRes.body.user.id);

    // Blocked while pending
    const blocked = await request(app).post('/api/auth/login').send({
      username: staffUsername,
      password: strongPassword,
    });
    expect(blocked.status).toBe(403);

    // Admin activates
    const act = await request(app)
      .patch(`/api/admin/users/${regRes.body.user.id}/activate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(act.status).toBe(200);

    // Login succeeds with HOSPITAL role
    const loginRes = await request(app).post('/api/auth/login').send({
      username: staffUsername,
      password: strongPassword,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('HOSPITAL');
    if (chosenHospitalId) {
      expect(loginRes.body.user.hospitalId).toBe(chosenHospitalId);
    }
  });
});
