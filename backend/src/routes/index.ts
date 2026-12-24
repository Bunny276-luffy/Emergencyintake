import { Router } from 'express';
import healthRoutes from './healthRoutes';
import authRoutes from './authRoutes';
import publicRoutes from './publicRoutes';
import ambulanceRoutes from './ambulanceRoutes';
import paramedicRoutes from './paramedicRoutes';
import hospitalRoutes from './hospitalRoutes';
import dispatchRoutes from './dispatchRoutes';
import adminRoutes from './adminRoutes';
import goldenHourRoutes from './goldenHourRoutes';

const router = Router();

// Health route group
router.use('/health', healthRoutes);

// Authentication route group
router.use('/auth', authRoutes);

// 6 Modular Application API route groups
router.use('/public', publicRoutes);
router.use('/ambulance', ambulanceRoutes);
router.use('/paramedic', paramedicRoutes);
router.use('/hospital', hospitalRoutes);
router.use('/dispatch', dispatchRoutes);
router.use('/admin', adminRoutes);

// Golden-Hour EMS endpoints (clinical safety, CV vision, voice NLP, dedup SOS, bed-holds, preauth, SBAR, offline sync)
router.use('/', goldenHourRoutes);

export default router;
