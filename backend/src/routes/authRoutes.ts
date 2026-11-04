import { Router } from 'express';
import { login, register } from '../controllers/authController';
import { loginLimiter } from '../middleware/rateLimiter';

const router = Router();

// POST /api/auth/login - Secure user sign in with rate limiting
router.post('/login', loginLimiter, login);

// POST /api/auth/register - Secure staff account registration (pending approval)
router.post('/register', loginLimiter, register);

export default router;
