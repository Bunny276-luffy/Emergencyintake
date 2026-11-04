import http from 'http';
import { io as ClientSocket, Socket as ClientSocketType } from 'socket.io-client';
import { app } from '../src/server/app';
import { webSocketManager } from '../src/server/websocket';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { dbService, prisma } from '../src/config/database';
import { ambulanceRepository } from '../src/repositories/AmbulanceRepository';
import { config } from '../src/config';

const generateToken = (payload: { id: string; role: string; [key: string]: any }): string =>
  jwt.sign(payload, config.jwtSecret, { expiresIn: '12h' });

describe('WebSocket Integration End-to-End Tests', () => {
  const originalEnv = process.env.DISABLE_AUTO_DISPATCH;

  let httpServer: http.Server;
  let port: number;
  const activeSockets: ClientSocketType[] = [];

  let ambulanceA: any;
  let ambulanceB: any;
  let dispatcherToken: string;
  let driverAToken: string;
  let driverBToken: string;

  const createdAmbulanceIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdIncidentIds: string[] = [];

  const cleanupCreatedRecords = async (): Promise<void> => {
    try {
      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
      if (createdIncidentIds.length > 0) {
        await prisma.emergencyIncident.deleteMany({
          where: { id: { in: createdIncidentIds } },
        });
      }
      if (createdAmbulanceIds.length > 0) {
        await prisma.ambulance.deleteMany({
          where: { id: { in: createdAmbulanceIds } },
        });
      }
    } catch {
      // Best-effort cleanup
    }
  };

  beforeAll(async () => {
    process.env.DISABLE_AUTO_DISPATCH = 'true';

    // 1. Initialize HTTP and WebSocket servers
    httpServer = http.createServer(app);
    webSocketManager.initialize(httpServer, '*');

    await new Promise<void>((resolve, reject) => {
      httpServer.listen(0, () => resolve());
      httpServer.on('error', reject);
    });

    const addr = httpServer.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
    if (!port) {
      throw new Error('Failed to bind HTTP server to ephemeral port');
    }

    // 2. Verify database health before creating any test records
    const dbHealth = await dbService.checkDatabaseHealth();
    if (dbHealth.status !== 'HEALTHY') {
      throw new Error(`Database health check failed during WebSocket test setup: ${dbHealth.message}`);
    }

    // 3. Create test records safely with unique test run identifiers
    const testRunId = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    try {
      ambulanceA = await ambulanceRepository.create({
        vehicleNumber: `TEST-AMB-A-${testRunId}`,
        driverName: 'Driver A',
        driverPhone: '+919876543210',
        status: 'AVAILABLE',
      });
      createdAmbulanceIds.push(ambulanceA.id);

      ambulanceB = await ambulanceRepository.create({
        vehicleNumber: `TEST-AMB-B-${testRunId}`,
        driverName: 'Driver B',
        driverPhone: '+919876543211',
        status: 'AVAILABLE',
      });
      createdAmbulanceIds.push(ambulanceB.id);

      const userA = await prisma.user.create({
        data: {
          username: `DriverA_${testRunId}`,
          role: 'AMBULANCE_DRIVER',
          ambulanceId: ambulanceA.id,
          passwordHash: '$2b$10$e8Q8s4V5Z1LqUf/z.XoV8.kSw3yI0Yk51Fv8C68.V1Q9B0C3D2E1G',
        },
      });
      createdUserIds.push(userA.id);

      const userB = await prisma.user.create({
        data: {
          username: `DriverB_${testRunId}`,
          role: 'AMBULANCE_DRIVER',
          ambulanceId: ambulanceB.id,
          passwordHash: '$2b$10$e8Q8s4V5Z1LqUf/z.XoV8.kSw3yI0Yk51Fv8C68.V1Q9B0C3D2E1G',
        },
      });
      createdUserIds.push(userB.id);

      dispatcherToken = generateToken({ id: `disp_${testRunId}`, role: 'DISPATCHER' });
      driverAToken = generateToken({ id: userA.id, role: 'AMBULANCE_DRIVER' });
      driverBToken = generateToken({ id: userB.id, role: 'AMBULANCE_DRIVER' });
    } catch (setupError) {
      await cleanupCreatedRecords();
      throw setupError;
    }
  });

  afterAll(async () => {
    if (originalEnv !== undefined) {
      process.env.DISABLE_AUTO_DISPATCH = originalEnv;
    } else {
      delete process.env.DISABLE_AUTO_DISPATCH;
    }

    // Disconnect all socket clients
    for (const socket of activeSockets) {
      if (socket.connected) {
        socket.disconnect();
      }
    }

    // Close HTTP server
    if (httpServer && httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }

    // Await all background prediction, dispatch, and audit operations before deleting records
    const { MLService } = require('../src/services/MLService');
    const { auditService } = require('../src/services/AuditService');
    const { autoDispatchService } = require('../src/services/AutoDispatchService');
    await MLService.waitForPendingPredictions();
    await autoDispatchService.waitForPendingDispatches();
    await auditService.waitForPendingWrites();

    // Clean up created test records safely
    await cleanupCreatedRecords();

    // Disconnect database client
    await dbService.disconnect();
  });

  const connectAndJoinRoom = (
    token: string,
    joinEvent: string,
    joinPayload?: any
  ): Promise<ClientSocketType> => {
    return new Promise((resolve, reject) => {
      const socket = ClientSocket(`http://localhost:${port}`, {
        auth: { token },
        reconnection: false,
        transports: ['websocket'],
      });
      activeSockets.push(socket);

      const timeout = setTimeout(() => {
        reject(new Error(`Timed out establishing socket connection / joining room for '${joinEvent}'`));
      }, 5000);

      socket.on('connect_error', (err) => {
        clearTimeout(timeout);
        reject(new Error(`Socket connection error: ${err.message}`));
      });

      socket.on('room_error', (err) => {
        clearTimeout(timeout);
        reject(new Error(`Room authorization error: ${err?.message || 'Unauthorized'}`));
      });

      socket.on('connect', () => {
        if (joinPayload !== undefined) {
          socket.emit(joinEvent, joinPayload);
        } else {
          socket.emit(joinEvent);
        }
      });

      socket.on('room_joined', () => {
        clearTimeout(timeout);
        resolve(socket);
      });
    });
  };

  it('End-to-End: Dispatcher receives incident on SOS', async () => {
    const dispatcherSocket = await connectAndJoinRoom(dispatcherToken, 'join_dispatcher_room');

    // Register event listener ahead of triggering REST action
    const incidentCreatedPromise = new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timed out waiting for INCIDENT_CREATED websocket event'));
      }, 5000);

      dispatcherSocket.once('INCIDENT_CREATED', (incident) => {
        clearTimeout(timeout);
        resolve(incident);
      });
    });

    // Trigger SOS report
    const res = await request(app)
      .post('/api/public/sos')
      .send({
        emergencyType: 'ACCIDENT',
        location: { latitude: 12.9, longitude: 77.5 },
        description: 'Car crash',
        reporterContact: '+919999999999',
      });

    if (res.status !== 201) {
      throw new Error(`SOS request returned status ${res.status}: ${JSON.stringify(res.body)}`);
    }

    expect(res.status).toBe(201);
    const incidentId = res.body?.data?.incident?.id || res.body?.incident?.id;
    if (incidentId) {
      createdIncidentIds.push(incidentId);
    }

    const receivedIncident = await incidentCreatedPromise;
    expect(receivedIncident).toBeDefined();
    expect(receivedIncident.emergencyType).toBe('ACCIDENT');
    expect(receivedIncident.description).toBe('Car crash');
  });

  it('End-to-End: Ambulance assignment routes to specific driver', async () => {
    // Both drivers join their respective authorized rooms
    const driverASocket = await connectAndJoinRoom(driverAToken, 'join_ambulance_room', {
      ambulanceId: ambulanceA.id,
    });
    const driverBSocket = await connectAndJoinRoom(driverBToken, 'join_ambulance_room', {
      ambulanceId: ambulanceB.id,
    });

    let bReceived = false;
    let bReceivedPayload: any = null;
    driverBSocket.on('AMBULANCE_ASSIGNED', (payload) => {
      bReceived = true;
      bReceivedPayload = payload;
    });

    const driverAReceivedPromise = new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Driver A timed out waiting for AMBULANCE_ASSIGNED event'));
      }, 5000);

      driverASocket.once('AMBULANCE_ASSIGNED', (data) => {
        clearTimeout(timeout);
        resolve(data);
      });
    });

    // 1. Create a new incident via Public SOS
    const sosRes = await request(app)
      .post('/api/public/sos')
      .send({
        emergencyType: 'STEMI',
        location: { latitude: 12.9, longitude: 77.5 },
        description: 'Heart attack',
        reporterContact: '+919999999998',
      });

    if (sosRes.status !== 201) {
      throw new Error(`SOS request returned status ${sosRes.status}: ${JSON.stringify(sosRes.body)}`);
    }

    const createdIncidentId = sosRes.body?.data?.incident?.id || sosRes.body?.incident?.id;
    if (createdIncidentId) {
      createdIncidentIds.push(createdIncidentId);
    }
    expect(createdIncidentId).toBeDefined();

    // 2. Assign ambulanceA to the incident
    const assignRes = await request(app)
      .post('/api/dispatch/assign')
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({
        incidentId: createdIncidentId,
        ambulanceId: ambulanceA.id,
      });

    if (assignRes.status !== 200) {
      throw new Error(`Assign request returned status ${assignRes.status}: ${JSON.stringify(assignRes.body)}`);
    }
    expect(assignRes.status).toBe(200);

    // 3. Await assignment event on Driver A
    const assignedData = await driverAReceivedPromise;
    expect(assignedData).toBeDefined();
    expect(assignedData.ambulanceId).toBe(ambulanceA.id);
    expect(assignedData.incidentId).toBe(createdIncidentId);

    // 4. Verify Driver B did NOT receive the event
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(bReceived).toBe(false);
    expect(bReceivedPayload).toBeNull();
  });
});
