import { Router } from 'express';
import {
  scoreClinicalVitals,
  analyzeSceneVision,
  triageVoiceTranscript,
  submitDeduplicatedSOS,
  confirmBedHold,
  divertBedHold,
  submitPreAuth,
  createSbarPacket,
  verifySbarPacket,
  syncOfflineQueue,
  searchSouthIndiaPlaces,
  getMyCitizenIncidents,
  getMyCitizenIncidentById,
} from '../controllers/goldenHourController';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate, optionalAuthenticate, requireRole } from '../middleware/authHandler';
import { publicSOSLimiter, publicAssistLimiter } from '../middleware/rateLimiter';

const router = Router();

// Public rate-limited SOS (optional JWT links citizen accounts), place autocomplete, scene vision, and voice triage
router.post('/sos', publicSOSLimiter, optionalAuthenticate, asyncHandler(submitDeduplicatedSOS));
router.get('/places/search', publicAssistLimiter, asyncHandler(searchSouthIndiaPlaces));
router.post('/predict/vision', publicAssistLimiter, asyncHandler(analyzeSceneVision));
router.post('/triage/voice', publicAssistLimiter, asyncHandler(triageVoiceTranscript));

// Authenticated Citizen private SOS history & ownership-isolated incident view
router.get(
  '/citizen/sos',
  authenticate,
  requireRole(['CITIZEN', 'ADMIN']),
  asyncHandler(getMyCitizenIncidents)
);
router.get(
  '/citizen/sos/:id',
  authenticate,
  requireRole(['CITIZEN', 'ADMIN']),
  asyncHandler(getMyCitizenIncidentById)
);

// Clinical Safety Scoring (NEWS2 + Shock Index + Split-Conformal ESI)
router.post(
  '/clinical/score',
  authenticate,
  requireRole(['PARAMEDIC', 'DISPATCHER', 'ADMIN']),
  asyncHandler(scoreClinicalVitals)
);

// 20-minute BedHold lifecycle
router.post(
  '/bed-holds/:holdId/confirm',
  authenticate,
  requireRole(['HOSPITAL', 'DISPATCHER', 'ADMIN']),
  asyncHandler(confirmBedHold)
);
router.post(
  '/bed-holds/:holdId/divert',
  authenticate,
  requireRole(['HOSPITAL', 'DISPATCHER', 'ADMIN']),
  asyncHandler(divertBedHold)
);

// En-route PM RAHAT / Aarogyasri / ABHA pre-authorization
router.post(
  '/preauth',
  authenticate,
  requireRole(['PARAMEDIC', 'HOSPITAL', 'DISPATCHER', 'ADMIN']),
  asyncHandler(submitPreAuth)
);

// Tamper-evident SHA-256 hash-chained SBAR digital handoff
router.post(
  '/sbar',
  authenticate,
  requireRole(['PARAMEDIC', 'DISPATCHER', 'ADMIN']),
  asyncHandler(createSbarPacket)
);
router.post(
  '/sbar/:sbarId/verify',
  authenticate,
  requireRole(['HOSPITAL', 'PARAMEDIC', 'DISPATCHER', 'ADMIN']),
  asyncHandler(verifySbarPacket)
);

// Idempotent offline outbox replay
router.post(
  '/offline-sync',
  authenticate,
  requireRole(['PARAMEDIC', 'AMBULANCE_DRIVER', 'DISPATCHER', 'ADMIN']),
  asyncHandler(syncOfflineQueue)
);

export default router;
