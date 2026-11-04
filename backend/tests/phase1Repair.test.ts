import request from 'supertest';
import { app } from '../src/server/app';
import { config, getValidatedJwtSecret } from '../src/config';
import { generateToken } from '../src/middleware/authHandler';
import jwt from 'jsonwebtoken';
import { assignAmbulanceSchema, executeRerouteSchema } from '../src/validation/dispatchSchemas';
import { updateLocationSchema } from '../src/validation/ambulanceSchemas';
import { validateIncidentStatusTransition } from '../src/utils/lifecycleValidator';

describe('Phase 1 Core Integration Repair Verification', () => {
  describe('1. Authentication Route Mounting & JWT Validation', () => {
    it('POST /api/auth/login should be mounted and return 400 on empty payload', async () => {
      const res = await request(app).post('/api/auth/login').send({});
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.message).toBe('Validation failed');
    });

    it('POST /api/auth/login should return 401 on non-existent credentials', async () => {
      const res = await request(app).post('/api/auth/login').send({
        username: 'non_existent_user_99999',
        password: 'wrong_password_123',
      });
      // Returns 401 Unauthorized (or 500 if DB is down, but NOT 404 Not Found)
      expect([401, 500]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it('JWT secret must be loaded from configuration without hardcoded fallback', () => {
      expect(config.jwtSecret).toBeDefined();
      expect(config.jwtSecret.length).toBeGreaterThan(0);
      expect(config.jwtSecret).not.toBe('emergency_super_secret_key_123!');
    });

    it('getValidatedJwtSecret should fail safely when secret is missing in non-test environment', () => {
      const originalSecret = process.env.JWT_SECRET;
      const originalEnv = process.env.NODE_ENV;
      try {
        delete process.env.JWT_SECRET;
        process.env.NODE_ENV = 'production';
        expect(() => getValidatedJwtSecret()).toThrow(/FATAL: JWT_SECRET environment variable is missing/);
      } finally {
        if (originalSecret) process.env.JWT_SECRET = originalSecret;
        process.env.NODE_ENV = originalEnv;
      }
    });

    it('generateToken should produce a valid token decodable with config.jwtSecret', () => {
      const payload = { id: 'TEST-USER-1', role: 'DISPATCHER' };
      const token = generateToken(payload);
      expect(token).toBeDefined();

      const decoded = jwt.verify(token, config.jwtSecret) as { id: string; role: string };
      expect(decoded.id).toBe('TEST-USER-1');
      expect(decoded.role).toBe('DISPATCHER');
    });
  });

  describe('2. Manual Dispatch API & Reroute Schemas', () => {
    it('assignAmbulanceSchema should accept correct incident, ambulance, and hospital parameters', () => {
      const validPayload = {
        incidentId: 'INC-101',
        ambulanceId: 'AMB-01',
        hospitalId: 'HOSP-01',
        notes: 'Manual dispatcher assignment',
      };
      const result = assignAmbulanceSchema.safeParse(validPayload);
      expect(result.success).toBe(true);
    });

    it('assignAmbulanceSchema should reject missing incidentId or ambulanceId', () => {
      const invalidPayload = {
        hospitalId: 'HOSP-01',
      };
      const result = assignAmbulanceSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
    });

    it('executeRerouteSchema should accept mandatory rerouting parameters', () => {
      const validReroute = {
        incidentId: 'INC-101',
        ambulanceId: 'AMB-01',
        newHospitalId: 'HOSP-02',
        reason: 'Original hospital ER at capacity',
      };
      const result = executeRerouteSchema.safeParse(validReroute);
      expect(result.success).toBe(true);
    });

    it('executeRerouteSchema should reject empty reroute reason', () => {
      const invalidReroute = {
        incidentId: 'INC-101',
        ambulanceId: 'AMB-01',
        newHospitalId: 'HOSP-02',
        reason: '',
      };
      const result = executeRerouteSchema.safeParse(invalidReroute);
      expect(result.success).toBe(false);
    });
  });

  describe('3. Ambulance Location Telemetry Validation', () => {
    it('updateLocationSchema should accept numeric coordinates', () => {
      const validCoords = {
        latitude: 12.9716,
        longitude: 77.5946,
      };
      const result = updateLocationSchema.safeParse(validCoords);
      expect(result.success).toBe(true);
    });

    it('updateLocationSchema should reject out-of-range latitude or longitude', () => {
      const outOfRange = {
        latitude: 95.0,
        longitude: 77.5946,
      };
      const result = updateLocationSchema.safeParse(outOfRange);
      expect(result.success).toBe(false);
    });

    it('updateLocationSchema should reject non-numeric coordinate payloads', () => {
      const invalidCoords = {
        latitude: '12.9716',
        longitude: { lat: 12.9716, lng: 77.5946 },
      };
      const result = updateLocationSchema.safeParse(invalidCoords);
      expect(result.success).toBe(false);
    });
  });

  describe('4. Lifecycle Status Consistency', () => {
    it('validateIncidentStatusTransition should permit DISPATCHED -> PARAMEDIC_EN_ROUTE', () => {
      expect(() => {
        validateIncidentStatusTransition('DISPATCHED', 'PARAMEDIC_EN_ROUTE');
      }).not.toThrow();
    });

    it('validateIncidentStatusTransition should permit PARAMEDIC_EN_ROUTE -> PATIENT_PICKED_UP', () => {
      expect(() => {
        validateIncidentStatusTransition('PARAMEDIC_EN_ROUTE', 'PATIENT_PICKED_UP');
      }).not.toThrow();
    });
  });
});
