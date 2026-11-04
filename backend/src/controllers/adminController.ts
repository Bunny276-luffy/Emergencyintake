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
  const incidents = await incidentRepository.findAll();
  const ambulances = await ambulanceRepository.findAll();
  const hospitals = await hospitalRepository.findAll();
  const errors = await systemErrorService.getSystemErrors({ resolved: false });

  const activeIncidents = incidents.filter(
    (i) => !['HANDOFF_COMPLETED', 'CANCELLED'].includes(i.status)
  ).length;

  const availableAmbulances = ambulances.filter((a) => a.status === 'AVAILABLE').length;

  const totalEmergencyBeds = hospitals.reduce(
    (acc, h) => acc + h.capacity.availableEmergencyBeds,
    0
  );

  const totalICUBeds = hospitals.reduce((acc, h) => acc + h.capacity.availableICUBeds, 0);

  res.status(HttpStatus.OK).json({
    success: true,
    data: {
      totalIncidents: incidents.length,
      activeIncidents,
      totalAmbulances: ambulances.length,
      availableAmbulances,
      totalHospitals: hospitals.length,
      availableEmergencyBeds: totalEmergencyBeds,
      availableICUBeds: totalICUBeds,
      unresolvedSystemErrors: errors.length,
    },
  });
};

export const getFleetStatus = async (req: Request, res: Response): Promise<void> => {
  const ambulances = await ambulanceRepository.findAll();
  res.status(HttpStatus.OK).json({
    success: true,
    data: ambulances,
    total: ambulances.length,
  });
};

export const getHospitalsOverview = async (req: Request, res: Response): Promise<void> => {
  const hospitals = await hospitalRepository.findAll();
  res.status(HttpStatus.OK).json({
    success: true,
    data: hospitals,
    total: hospitals.length,
  });
};

export const listUsers = async (req: Request, res: Response): Promise<void> => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      role: true,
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
