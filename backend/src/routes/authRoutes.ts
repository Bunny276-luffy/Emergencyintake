import { Router } from 'express';
import {
  login,
  register,
  getMe,
  refreshSession,
  logout,
  searchAssignableUnits,
} from '../controllers/authController';
import { authenticate } from '../middleware/authHandler';
import { loginLimiter, registerLimiter, publicAssistLimiter } from '../middleware/rateLimiter';

const router = Router();

// POST /api/auth/login - Secure sign in with rate limiting (email, mobile, or Operator ID)
router.post('/login', loginLimiter, login);

// POST /api/auth/register - Citizen (instant active) & EMS staff (pending approval) registration
router.post('/register', registerLimiter, register);

// GET /api/auth/me - Verify current JWT and return safe user profile
router.get('/me', authenticate, getMe);

// POST /api/auth/refresh - Rotate access + refresh JWT tokens
router.post('/refresh', loginLimiter, refreshSession);

// POST /api/auth/logout - Sign out endpoint
router.post('/logout', logout);

// GET /api/auth/units?q=&type=hospital|ambulance - Public unit lookup for staff registration
router.get('/units', publicAssistLimiter, searchAssignableUnits);

export default router;
