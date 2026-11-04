import { Request, Response } from 'express';
import { prisma } from '../config/database';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { generateToken } from '../middleware/authHandler';
import { HttpStatus } from '../utils/httpStatus';
import { logger } from '../utils/logger';

const loginSchema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

const registerSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username cannot exceed 50 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Username can only contain alphanumeric characters, underscores, and hyphens'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.enum(['DISPATCHER', 'AMBULANCE_DRIVER', 'PARAMEDIC', 'HOSPITAL', 'ADMIN']),
  fullName: z.string().optional(),
  email: z.string().email('Invalid email address').optional(),
  phone: z.string().optional(),
});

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

    const { username, password } = parsed.data;

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { id: username },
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

    res.status(HttpStatus.OK).json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        ambulanceId: user.ambulanceId,
        paramedicId: user.paramedicId,
        hospitalId: user.hospitalId,
      },
    });
  } catch (error) {
    logger.error(`Login error: ${error}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: 'An unexpected error occurred' });
  }
};

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(HttpStatus.BAD_REQUEST).json({
        success: false,
        error: { message: 'Validation failed', details: parsed.error.issues },
      });
      return;
    }

    const { username, password, role } = parsed.data;

    // Strict Security Rule: Administrative roles cannot be self-registered
    if (role === 'ADMIN') {
      res.status(HttpStatus.FORBIDDEN).json({
        success: false,
        error: { message: 'Administrative roles cannot be self-registered. An administrator must provision admin accounts.' },
      });
      return;
    }

    // Check for duplicate username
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

    // Security Invariant: Staff registrations are created in inactive/pending approval status
    const newUser = await prisma.user.create({
      data: {
        username,
        passwordHash,
        role,
        isActive: false, // Requires Admin review and activation
      },
      select: {
        id: true,
        username: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    res.status(HttpStatus.CREATED).json({
      success: true,
      message: 'Staff account registration submitted successfully. Your account is pending administrator review and activation.',
      user: newUser,
    });
  } catch (error) {
    logger.error(`Registration error: ${error}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: 'An unexpected error occurred during registration' });
  }
};
