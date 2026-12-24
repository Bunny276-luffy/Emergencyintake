import { Request, Response } from 'express';
import { systemErrorService } from '../services/SystemErrorService';
import { auditService } from '../services/AuditService';
import { healthService } from '../services/HealthService';
import { incidentRepository } from '../repositories/IncidentRepository';
import { ambulanceRepository } from '../repositories/AmbulanceRepository';
import { hospitalRepository } from '../repositories/HospitalRepository';
import { HttpStatus } from '../utils/httpStatus';
import { ErrorSeverity, SystemErrorSource } from '../errors/ErrorSeverity';
import { prisma } from '../config/database';
import bcrypt from 'bcryptjs';

export const getSystemErrors = async (req: Request, res: Response): Promise<void> => {
  const { severity, source, resolved } = req.query;

  const errors = await systemErrorService.getSystemErrors({
    severity: severity as ErrorSeverity,
    source: source as SystemErrorSource,
    resolved: resolved !== undefined ? resolved === 'true' : undefined,
  });

  res.status(HttpStatus.OK).json({
    success: true,
    data: errors,
    total: errors.length,
  });
};

export const resolveSystemError = async (req: Request, res: Response): Promise<void> => {
  const { errorId } = req.params;

  const success = await systemErrorService.resolveError(errorId);

  res.status(HttpStatus.OK).json({
    success,
    message: success ? `Error ${errorId} resolved` : `Error ${errorId} not found`,
  });
};

export const getAuditLogs = async (req: Request, res: Response): Promise<void> => {
  const { who, source, action, result, incidentId } = req.query;

  const logs = await auditService.getAuditLogs({
    who: who as string,
    source: source as string,
    action: action as string,
    result: result as 'SUCCESS' | 'FAILURE' | 'PENDING',
    incidentId: incidentId as string,
  });

  res.status(HttpStatus.OK).json({
    success: true,
    data: logs,
    total: logs.length,
  });
};

export const getAdminSystemHealth = async (req: Request, res: Response): Promise<void> => {
  const health = await healthService.getSystemHealth();
  res.status(HttpStatus.OK).json({
    success: true,
    data: health,
  });
};

export const getSystemStats = async (req: Request, res: Response): Promise<void> => {
  const [
    totalIncidents,
    activeIncidents,
    totalAmbulances,
    availableAmbulances,
    totalHospitals,
    bedAgg,
    errors,
  ] = await Promise.all([
    prisma.emergencyIncident.count(),
    prisma.emergencyIncident.count({ where: { status: { notIn: ['HANDOFF_COMPLETED', 'CANCELLED'] } } }),
    prisma.ambulance.count(),
    prisma.ambulance.count({ where: { status: 'AVAILABLE' } }),
    prisma.hospital.count(),
    prisma.hospital.aggregate({ _sum: { availableEmergencyBeds: true, availableICUBeds: true } }),
    systemErrorService.getSystemErrors({ resolved: false }),
  ]);

  res.status(HttpStatus.OK).json({
    success: true,
    data: {
      totalIncidents,
      activeIncidents,
      totalAmbulances,
      availableAmbulances,
      totalHospitals,
      availableEmergencyBeds: bedAgg._sum.availableEmergencyBeds ?? 0,
      availableICUBeds: bedAgg._sum.availableICUBeds ?? 0,
      unresolvedSystemErrors: errors.length,
    },
  });
};

export const getFleetStatus = async (req: Request, res: Response): Promise<void> => {
  const records = await prisma.ambulance.findMany({
    take: 100,
    orderBy: [{ status: 'asc' }, { id: 'asc' }],
  });
  const total = await prisma.ambulance.count();
  res.status(HttpStatus.OK).json({
    success: true,
    data: records.map((r) => ({
      id: r.id,
      vehicleNumber: r.vehicleNumber,
      driverName: r.driverName,
      driverPhone: r.driverPhone,
      status: r.status,
      fleetTier: r.fleetTier,
      currentLocation: r.latitude !== null && r.longitude !== null ? { latitude: r.latitude, longitude: r.longitude } : undefined,
      lastUpdated: r.lastUpdated.toISOString(),
    })),
    total,
  });
};

export const getHospitalsOverview = async (req: Request, res: Response): Promise<void> => {
  const records = await prisma.hospital.findMany({
    take: 100,
    orderBy: [{ traumaCenterLevel: 'asc' }, { name: 'asc' }],
  });
  const total = await prisma.hospital.count();
  res.status(HttpStatus.OK).json({
    success: true,
    data: records.map((r) => ({
      id: r.id,
      name: r.name,
      location: { latitude: r.latitude, longitude: r.longitude, address: r.address || undefined },
      contactNumber: r.contactNumber,
      capacity: {
        totalBeds: r.totalBeds,
        availableICUBeds: r.availableICUBeds,
        availableEmergencyBeds: r.availableEmergencyBeds,
        availableVentilators: r.availableVentilators,
        traumaCenterLevel: r.traumaCenterLevel,
        acceptingPatients: r.acceptingPatients,
      },
      specialties: r.specialties || [],
      lastCapacityUpdate: r.lastCapacityUpdate.toISOString(),
    })),
    total,
  });
};

export const listUsers = async (req: Request, res: Response): Promise<void> => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      role: true,
      fullName: true,
      email: true,
      phone: true,
      isActive: true,
      createdAt: true,
      ambulanceId: true,
      paramedicId: true,
      hospitalId: true,
      ambulance: { select: { vehicleNumber: true, driverName: true } },
      hospital: { select: { name: true } },
      paramedic: { select: { name: true, unitNumber: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.status(HttpStatus.OK).json({
    success: true,
    data: users,
    total: users.length,
  });
};

export const activateUser = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { isActive, role, ambulanceId, hospitalId, paramedicId } = req.body;
  const updateData: any = {};
  if (typeof isActive === 'boolean') updateData.isActive = isActive;
  if (role) updateData.role = role;
  if (ambulanceId !== undefined) updateData.ambulanceId = ambulanceId || null;
  if (hospitalId !== undefined) updateData.hospitalId = hospitalId || null;
  if (paramedicId !== undefined) updateData.paramedicId = paramedicId || null;

  const user = await prisma.user.update({
    where: { id: userId },
    data: updateData,
    select: { id: true, username: true, role: true, isActive: true },
  });

  res.status(HttpStatus.OK).json({
    success: true,
    message: `User ${user.username} account updated successfully`,
    data: user,
  });
};

export const createAdminUser = async (req: Request, res: Response): Promise<void> => {
  const { username, password, role, ambulanceId, hospitalId, paramedicId, isActive } = req.body;
  if (!username || !password || !role) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Username, password, and role are required' },
    });
    return;
  }

  const existing = await prisma.user.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
  });

  if (existing) {
    res.status(HttpStatus.CONFLICT).json({
      success: false,
      error: { message: `Username '${username}' is already in use.` },
    });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      username,
      passwordHash,
      role,
      isActive: isActive !== undefined ? isActive : true,
      ambulanceId: ambulanceId || null,
      hospitalId: hospitalId || null,
      paramedicId: paramedicId || null,
    },
    select: { id: true, username: true, role: true, isActive: true, createdAt: true },
  });

  res.status(HttpStatus.CREATED).json({
    success: true,
    message: `Staff user '${user.username}' created successfully`,
    data: user,
  });
};

export const deleteUser = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  await prisma.user.delete({ where: { id: userId } });
  res.status(HttpStatus.OK).json({
    success: true,
    message: `User ${userId} deleted successfully`,
  });
};
