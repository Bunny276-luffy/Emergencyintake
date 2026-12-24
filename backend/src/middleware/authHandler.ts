import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    role: string;
    typ?: string;
  };
}

export const authenticate = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: { message: 'Missing or invalid authorization header' } });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as { id: string; role: string; typ?: string };
    if (decoded.typ === 'refresh') {
      return res.status(401).json({ success: false, error: { message: 'Refresh token cannot be used for API access' } });
    }
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ success: false, error: { message: 'Invalid or expired token' } });
  }
};

export const optionalAuthenticate = (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as { id: string; role: string; typ?: string };
    if (decoded.typ !== 'refresh') {
      req.user = decoded;
    }
  } catch {
    // Bystander SOS must still work even if stale token is present in browser storage
  }
  next();
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: { message: 'Insufficient permissions for this action' } });
    }
    next();
  };
};

export const generateToken = (payload: { id: string; role: string }): string => {
  return jwt.sign({ ...payload, typ: 'access' }, config.jwtSecret, { expiresIn: '12h' });
};

export const generateRefreshToken = (payload: { id: string; role: string }): string => {
  return jwt.sign({ ...payload, typ: 'refresh' }, config.jwtSecret, { expiresIn: '7d' });
};
