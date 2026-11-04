import request from 'supertest';
import { app } from '../src/server/app';
import { prisma } from '../src/config/database';
import jwt from 'jsonwebtoken';
import { config } from '../src/config';

describe('Authentication Registration & Admin User Governance Suite', () => {
  const testPrefix = `test_reg_${Date.now()}`;
  const testStaffUsername = `${testPrefix}_para`;
  const testStaffPassword = 'StrongPassword@123';
  const testAdminProvisioned = `${testPrefix}_disp`;

  const createdUserIds: string[] = [];

  const adminToken = jwt.sign(
    { id: 'ADMIN-TEST-USER', role: 'ADMIN' },
    config.jwtSecret,
    { expiresIn: '1h' }
  );

  const dispatcherToken = jwt.sign(
    { id: 'DISPATCHER-TEST-USER', role: 'DISPATCHER' },
    config.jwtSecret,
    { expiresIn: '1h' }
  );

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      }).catch(() => { });
    }
  });

  describe('1. Self-Registration Security Restrictions (POST /api/auth/register)', () => {
    it('should reject registration with missing username or password', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ role: 'PARAMEDIC' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBeDefined();
    });

    it('should reject registration when password is shorter than 8 characters', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          username: `${testPrefix}_short`,
          password: '123',
          role: 'PARAMEDIC',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should strictly reject self-registration attempts for ADMIN role with 403', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          username: `${testPrefix}_fake_admin`,
          password: testStaffPassword,
          role: 'ADMIN',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toMatch(/Administrative roles cannot be self-registered/i);
    });

    it('should successfully register a legitimate staff responder in pending approval status (isActive: false)', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          username: testStaffUsername,
          password: testStaffPassword,
          role: 'PARAMEDIC',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const user = res.body.user || res.body.data;
      expect(user).toBeDefined();
      expect(user.username).toBe(testStaffUsername);
      expect(user.role).toBe('PARAMEDIC');
      expect(user.isActive).toBe(false); // Security invariant: pending approval

      if (user.id) {
        createdUserIds.push(user.id);
      }
    });

    it('should reject registration with duplicate username with 409 Conflict', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          username: testStaffUsername,
          password: testStaffPassword,
          role: 'PARAMEDIC',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toMatch(/already in use/i);
    });
  });

  describe('2. Login Gate for Pending Accounts (POST /api/auth/login)', () => {
    it('should prevent pending staff accounts from logging in before admin approval (403)', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          username: testStaffUsername,
          password: testStaffPassword,
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      const errMsg = res.body.error?.message || res.body.error;
      expect(errMsg).toMatch(/pending administrator/i);
    });
  });

  describe('3. Admin User Management & Activation (RBAC Protected)', () => {
    it('should reject unauthorized access to GET /api/admin/users with 401', async () => {
      const res = await request(app).get('/api/admin/users');
      expect(res.status).toBe(401);
    });

    it('should reject non-admin users from accessing GET /api/admin/users with 403', async () => {
      const res = await request(app)
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${dispatcherToken}`);

      expect(res.status).toBe(403);
    });

    it('should allow authenticated admin to retrieve user directory including newly registered user', async () => {
      const res = await request(app)
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);

      const found = res.body.data.find((u: any) => u.username === testStaffUsername);
      expect(found).toBeDefined();
      expect(found.isActive).toBe(false);
    });

    it('should allow admin to activate the pending staff member (PATCH /api/admin/users/:userId/activate)', async () => {
      const targetUserId = createdUserIds[0];
      expect(targetUserId).toBeDefined();

      const res = await request(app)
        .patch(`/api/admin/users/${targetUserId}/activate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isActive).toBe(true);
    });

    it('should allow activated staff member to log in successfully and obtain JWT token', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          username: testStaffUsername,
          password: testStaffPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();
      expect(res.body.user.username).toBe(testStaffUsername);
      expect(res.body.user.role).toBe('PARAMEDIC');
    });

    it('should allow admin to provision a new staff user directly (POST /api/admin/users)', async () => {
      const res = await request(app)
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          username: testAdminProvisioned,
          password: 'AdminProvisionedPassword@123',
          role: 'DISPATCHER',
          isActive: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.username).toBe(testAdminProvisioned);
      expect(res.body.data.isActive).toBe(true);

      if (res.body.data.id) {
        createdUserIds.push(res.body.data.id);
      }
    });

    it('should allow admin to delete an operational user account (DELETE /api/admin/users/:userId)', async () => {
      const userToDelete = createdUserIds[createdUserIds.length - 1];
      const res = await request(app)
        .delete(`/api/admin/users/${userToDelete}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify deletion from database
      const check = await prisma.user.findUnique({ where: { id: userToDelete } });
      expect(check).toBeNull();

      // Remove from cleanup queue since already deleted
      const idx = createdUserIds.indexOf(userToDelete);
      if (idx !== -1) createdUserIds.splice(idx, 1);
    });
  });
});
