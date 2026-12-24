import { Request, Response } from 'express';
import { prisma } from '../config/database';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config';
import {
  AuthenticatedRequest,
  generateRefreshToken,
  generateToken,
} from '../middleware/authHandler';
import { HttpStatus } from '../utils/httpStatus';
import { logger } from '../utils/logger';

const safeUserSelect = {
  id: true,
  username: true,
  role: true,
  fullName: true,
  email: true,
  phone: true,
  bloodGroup: true,
  emergencyContact: true,
  abhaId: true,
  isActive: true,
  ambulanceId: true,
  paramedicId: true,
  hospitalId: true,
  createdAt: true,
};

const loginSchema = z.object({
  username: z.string().min(1, 'Email, mobile, or Operator ID is required').optional(),
  identifier: z.string().min(1, 'Email, mobile, or Operator ID is required').optional(),
  password: z.string().min(1, 'Password is required'),
}).refine((d) => Boolean(d.username || d.identifier), {
  message: 'Username, email, phone, or Operator ID is required',
});

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters')
  .refine((val) => /[A-Za-z]/.test(val) && /\d/.test(val), {
    message: 'Password must contain at least one letter and one number',
  });

const registerSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username cannot exceed 50 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Username can only contain alphanumeric characters, underscores, and hyphens')
    .optional(),
  password: strongPasswordSchema,
  role: z.enum(['CITIZEN', 'DISPATCHER', 'AMBULANCE_DRIVER', 'PARAMEDIC', 'HOSPITAL', 'ADMIN']),
  fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120).optional(),
  email: z.string().email('Invalid email address').optional().or(z.literal('')),
  phone: z.string().min(8, 'Enter a valid mobile number').max(20).optional().or(z.literal('')),
  bloodGroup: z.string().max(10).optional().or(z.literal('')),
  emergencyContact: z.string().max(40).optional().or(z.literal('')),
  abhaId: z.string().max(40).optional().or(z.literal('')),
  hospitalId: z.string().max(120).optional().or(z.literal('')),
  ambulanceId: z.string().max(120).optional().or(z.literal('')),
  paramedicId: z.string().max(120).optional().or(z.literal('')),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

const normalizeOptional = (val?: string) => {
  const trimmed = val?.trim();
  return trimmed ? trimmed : undefined;
};

const deriveCitizenUsername = (email?: string, phone?: string): string => {
  const base = email
    ? email.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20)
    : phone
      ? `mob_${phone.replace(/\D/g, '').slice(-8)}`
      : 'citizen';
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'citizen'}_${suffix}`;
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(HttpStatus.BAD_REQUEST).json({
        success: false,
        error: { message: 'Validation failed', details: parsed.error.issues },
      });
      return;
    }

    const identifier = (parsed.data.username || parsed.data.identifier || '').trim();
    const { password } = parsed.data;

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { email: { equals: identifier, mode: 'insensitive' } },
          { phone: identifier },
          { id: identifier },
        ],
      },
    });

    if (!user) {
      res.status(HttpStatus.UNAUTHORIZED).json({ success: false, error: { message: 'Invalid credentials' } });
      return;
    }

    if (!user.isActive) {
      res.status(HttpStatus.FORBIDDEN).json({
        success: false,
        error: { message: 'Account is pending administrator approval. Please contact a system administrator.' },
      });
      return;
    }

    const passwordMatch = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatch) {
      res.status(HttpStatus.UNAUTHORIZED).json({ success: false, error: { message: 'Invalid credentials' } });
      return;
    }

    const token = generateToken({ id: user.id, role: user.role });
    const refreshToken = generateRefreshToken({ id: user.id, role: user.role });

    res.status(HttpStatus.OK).json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        bloodGroup: user.bloodGroup,
        emergencyContact: user.emergencyContact,
        abhaId: user.abhaId,
        isActive: user.isActive,
        ambulanceId: user.ambulanceId,
        paramedicId: user.paramedicId,
        hospitalId: user.hospitalId,
      },
    });
  } catch (error) {
    logger.error(`Login error: ${error}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'An unexpected error occurred' },
    });
  }
};

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(HttpStatus.BAD_REQUEST).json({
        success: false,
        error: { message: parsed.error.issues[0]?.message || 'Validation failed', details: parsed.error.issues },
      });
      return;
    }

    const { password, role } = parsed.data;
    const email = normalizeOptional(parsed.data.email)?.toLowerCase();
    const phone = normalizeOptional(parsed.data.phone);
    const fullName = normalizeOptional(parsed.data.fullName);
    const bloodGroup = normalizeOptional(parsed.data.bloodGroup);
    const emergencyContact = normalizeOptional(parsed.data.emergencyContact);
    const abhaId = normalizeOptional(parsed.data.abhaId);
    const hospitalId = normalizeOptional(parsed.data.hospitalId);
    const ambulanceId = normalizeOptional(parsed.data.ambulanceId);
    const paramedicId = normalizeOptional(parsed.data.paramedicId);

    // Strict Security Rule: Administrative roles cannot be self-registered
    if (role === 'ADMIN') {
      res.status(HttpStatus.FORBIDDEN).json({
        success: false,
        error: { message: 'Administrative roles cannot be self-registered. An administrator must provision admin accounts.' },
      });
      return;
    }

    let username = normalizeOptional(parsed.data.username);
    if (!username) {
      if (role !== 'CITIZEN') {
        res.status(HttpStatus.BAD_REQUEST).json({
          success: false,
          error: { message: 'Username is required for EMS staff registration.' },
        });
        return;
      }
      if (!email && !phone) {
        res.status(HttpStatus.BAD_REQUEST).json({
          success: false,
          error: { message: 'Provide an email address or mobile number to register a citizen account.' },
        });
        return;
      }
      username = deriveCitizenUsername(email, phone);
    }

    // Check for duplicate username or email
    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
        ],
      },
      select: { id: true, username: true, email: true },
    });

    if (existing) {
      const conflictField =
        email && existing.email?.toLowerCase() === email
          ? `Email '${email}' is already in use.`
          : `Username '${username}' is already in use.`;
      res.status(HttpStatus.CONFLICT).json({
        success: false,
        error: { message: conflictField },
      });
      return;
    }

    // Validate optional linked EMS unit IDs for staff accounts
    if (role !== 'CITIZEN') {
      if (hospitalId) {
        const hosp = await prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
        if (!hosp) {
          res.status(HttpStatus.BAD_REQUEST).json({
            success: false,
            error: { message: `Selected hospital '${hospitalId}' was not found.` },
          });
          return;
        }
      }
      if (ambulanceId) {
        const amb = await prisma.ambulance.findUnique({ where: { id: ambulanceId }, select: { id: true } });
        if (!amb) {
          res.status(HttpStatus.BAD_REQUEST).json({
            success: false,
            error: { message: `Selected ambulance unit '${ambulanceId}' was not found.` },
          });
          return;
        }
        const alreadyLinked = await prisma.user.findFirst({ where: { ambulanceId }, select: { id: true } });
        if (alreadyLinked) {
          res.status(HttpStatus.CONFLICT).json({
            success: false,
            error: { message: 'Selected ambulance unit is already linked to another operator account.' },
          });
          return;
        }
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Citizen accounts are active immediately and get JWT + refresh session.
    // Security Invariant: Staff registrations stay pending approval (isActive: false).
    if (role === 'CITIZEN') {
      const citizen = await prisma.user.create({
        data: {
          username,
          passwordHash,
          role: 'CITIZEN',
          fullName: fullName || username,
          email: email || null,
          phone: phone || null,
          bloodGroup: bloodGroup || null,
          emergencyContact: emergencyContact || null,
          abhaId: abhaId || null,
          isActive: true,
        },
        select: safeUserSelect,
      });

      const token = generateToken({ id: citizen.id, role: citizen.role });
      const refreshToken = generateRefreshToken({ id: citizen.id, role: citizen.role });

      res.status(HttpStatus.CREATED).json({
        success: true,
        message: 'Citizen account created successfully.',
        token,
        refreshToken,
        user: citizen,
      });
      return;
    }

    const newStaff = await prisma.user.create({
      data: {
        username,
        passwordHash,
        role,
        fullName: fullName || null,
        email: email || null,
        phone: phone || null,
        hospitalId: hospitalId || null,
        ambulanceId: ambulanceId || null,
        paramedicId: paramedicId || null,
        isActive: false,
      },
      select: safeUserSelect,
    });

    res.status(HttpStatus.CREATED).json({
      success: true,
      message: 'Staff account registration submitted successfully. Your account is pending administrator review and activation.',
      user: newStaff,
    });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      res.status(HttpStatus.CONFLICT).json({
        success: false,
        error: { message: 'An account with this username, email, or unit is already in use.' },
      });
      return;
    }
    logger.error(`Registration error: ${error}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'An unexpected error occurred during registration' },
    });
  }
};

export const getMe = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(HttpStatus.UNAUTHORIZED).json({
        success: false,
        error: { message: 'Unauthorized' },
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: safeUserSelect,
    });

    if (!user) {
      res.status(HttpStatus.UNAUTHORIZED).json({
        success: false,
        error: { message: 'Account no longer exists' },
      });
      return;
    }

    if (!user.isActive) {
      res.status(HttpStatus.FORBIDDEN).json({
        success: false,
        error: { message: 'Account is inactive or pending administrator approval.' },
      });
      return;
    }

    res.status(HttpStatus.OK).json({
      success: true,
      user,
    });
  } catch (error) {
    logger.error(`getMe error: ${error}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Failed to retrieve profile' },
    });
  }
};

export const refreshSession = async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(HttpStatus.BAD_REQUEST).json({
        success: false,
        error: { message: 'Refresh token is required' },
      });
      return;
    }

    const decoded = jwt.verify(parsed.data.refreshToken, config.jwtSecret) as {
      id: string;
      role: string;
      typ?: string;
    };

    if (decoded.typ !== 'refresh') {
      res.status(HttpStatus.UNAUTHORIZED).json({
        success: false,
        error: { message: 'Invalid refresh token type' },
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: safeUserSelect,
    });

    if (!user || !user.isActive) {
      res.status(HttpStatus.UNAUTHORIZED).json({
        success: false,
        error: { message: 'Account is unavailable or inactive' },
      });
      return;
    }

    const token = generateToken({ id: user.id, role: user.role });
    const refreshToken = generateRefreshToken({ id: user.id, role: user.role });

    res.status(HttpStatus.OK).json({
      success: true,
      token,
      refreshToken,
      user,
    });
  } catch {
    res.status(HttpStatus.UNAUTHORIZED).json({
      success: false,
      error: { message: 'Invalid or expired refresh token' },
    });
  }
};

export const logout = async (_req: Request, res: Response): Promise<void> => {
  res.status(HttpStatus.OK).json({
    success: true,
    message: 'Signed out successfully.',
  });
};

export const searchAssignableUnits = async (req: Request, res: Response): Promise<void> => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'hospital').toLowerCase();

  if (type === 'ambulance') {
    const ambulances = await prisma.ambulance.findMany({
      where: q.length >= 2
        ? {
            OR: [
              { vehicleNumber: { contains: q, mode: 'insensitive' } },
              { id: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
      select: { id: true, vehicleNumber: true, fleetTier: true, status: true },
      orderBy: { vehicleNumber: 'asc' },
      take: 10,
    });
    res.status(HttpStatus.OK).json({ success: true, data: ambulances });
    return;
  }

  const hospitals = await prisma.hospital.findMany({
    where: q.length >= 2
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { address: { contains: q, mode: 'insensitive' } },
          ],
        }
      : { acceptingPatients: true },
    select: { id: true, name: true, address: true, traumaCenterLevel: true },
    orderBy: [{ traumaCenterLevel: 'asc' }, { name: 'asc' }],
    take: 10,
  });
  res.status(HttpStatus.OK).json({ success: true, data: hospitals });
};
