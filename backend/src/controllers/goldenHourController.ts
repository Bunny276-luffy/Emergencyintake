import { Response, Request } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/authHandler';
import { AuthorizationService } from '../services/AuthorizationService';
import { clinicalSafetyService } from '../services/ClinicalSafetyService';
import { incidentService } from '../services/IncidentService';
import { deduplicationService } from '../services/DeduplicationService';
import { reservationRepository } from '../repositories/ReservationRepository';
import { autoDispatchService } from '../services/AutoDispatchService';
import { preAuthService } from '../services/PreAuthService';
import { sbarHandoffService } from '../services/SBARHandoffService';
import { offlineSyncService } from '../services/OfflineSyncService';
import { dispatchSummaryService } from '../services/DispatchSummaryService';
import { hospitalRepository } from '../repositories/HospitalRepository';
import { prisma, dbService } from '../config/database';
import { auditService } from '../services/AuditService';

// South India service geofence (TS, AP, KA, TN, KL, PY)
export const isInSouthIndia = (lat: number, lon: number): boolean =>
  lat >= 8.05 && lat <= 19.95 && lon >= 73.95 && lon <= 84.85;
import { webSocketManager } from '../server/websocket';
import { HttpStatus } from '../utils/httpStatus';
import { reportPublicSOSSchema } from '../validation/publicSchemas';
import { logger } from '../utils/logger';

const ML_SERVICE_URL = () => process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';

const clinicalScoreSchema = z.object({
  incidentId: z.string().min(1),
  heartRate: z.number().min(0).max(300),
  respiratoryRate: z.number().min(0).max(100),
  spo2: z.number().min(0).max(100),
  systolicBp: z.number().min(0).max(300),
  diastolicBp: z.number().min(0).max(250).optional(),
  temperatureCelsius: z.number().min(20).max(45).default(37.0),
  gcs: z.number().min(3).max(15).default(15),
  conscious: z.enum(['ALERT', 'CONFUSIONAL', 'RESPONSIVE_TO_PAIN', 'UNRESPONSIVE']).optional(),
  oxygenSupplemented: z.boolean().optional(),
  age: z.number().min(0).max(120).optional(),
  incidentType: z.string().optional(),
  source: z.enum(['PARAMEDIC', 'IoT', 'AI_ESTIMATION']).optional(),
});

const visionSchema = z.object({
  imageBase64: z.string().min(1).optional(),
  image_base64: z.string().min(1).optional(),
  image: z.string().min(1).optional(),
}).refine((d) => Boolean(d.imageBase64 || d.image_base64 || d.image), {
  message: 'imageBase64 (or image_base64 / image) is required',
});

const voiceSchema = z.object({
  transcript: z.string().min(1),
  lang: z.enum(['en', 'te', 'hi', 'auto']).optional(),
  language: z.enum(['en', 'te', 'hi', 'auto']).optional(),
});

const divertSchema = z.object({
  reason: z.string().min(1, 'Rejection/diversion reason is required'),
});

const preAuthSchema = z.object({
  type: z.enum(['PM_RAHAT', 'AAROGYASRI', 'ABHA']).optional(),
  scheme: z.enum(['PM_RAHAT', 'AAROGYASRI', 'ABHA']).optional(),
  incidentId: z.string().min(1),
  patientId: z.string().optional(),
  amount: z.number().positive().optional(),
  amountInr: z.number().positive().optional(),
}).refine((d) => Boolean(d.type || d.scheme), {
  message: 'type or scheme is required',
});

const sbarCreateSchema = z.object({
  id: z.string().min(1).optional(),
  incidentId: z.string().min(1),
  content: z.string().optional(),
  situation: z.string().optional(),
  background: z.string().optional(),
  assessment: z.string().optional(),
  recommendation: z.string().optional(),
  paramedicId: z.string().optional(),
});

const sbarVerifySchema = z.object({
  hash: z.string().min(1).optional(),
  erClinicianId: z.string().optional(),
});

const offlineSyncSchema = z.object({
  entries: z.array(z.object({
    deviceId: z.string().min(1),
    idempotencyKey: z.string().min(1),
    payload: z.any(),
    checksum: z.string().min(1),
    type: z.enum(['VITALS', 'GPS', 'SBAR']).default('VITALS'),
  })).min(1),
});

export const scoreClinicalVitals = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const parsed = clinicalScoreSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const hasAccess = await AuthorizationService.canAccessIncident(req.user!, parsed.data.incidentId);
  if (!hasAccess) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Unauthorized to score vitals for this incident' },
    });
    return;
  }

  const result = await clinicalSafetyService.score(parsed.data, {
    source: parsed.data.source ?? 'PARAMEDIC',
  });

  res.status(HttpStatus.OK).json({ success: true, data: result });
};

export const analyzeSceneVision = async (req: Request, res: Response): Promise<void> => {
  const parsed = visionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const imagePayload = parsed.data.imageBase64 || parsed.data.image_base64 || parsed.data.image;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const mlRes = await fetch(`${ML_SERVICE_URL()}/predict/vision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: imagePayload }),
      signal: controller.signal,
    });
    const body: any = await mlRes.json().catch(() => ({}));
    if (!mlRes.ok) {
      res.status(mlRes.status >= 400 && mlRes.status < 500 ? mlRes.status : 502).json({
        success: false,
        error: { message: body?.detail || `ML vision returned HTTP ${mlRes.status}` },
      });
      return;
    }
    res.status(HttpStatus.OK).json({ success: true, data: body });
  } catch (err: any) {
    logger.warn(`[VISION_PROXY] ML /predict/vision error: ${err.message}`);
    res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
      success: false,
      error: { message: 'ML vision service unavailable' },
    });
  } finally {
    clearTimeout(timeout);
  }
};

export const triageVoiceTranscript = async (req: Request, res: Response): Promise<void> => {
  const parsed = voiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const language = parsed.data.language || parsed.data.lang || 'auto';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const mlRes = await fetch(`${ML_SERVICE_URL()}/triage/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: parsed.data.transcript, language }),
      signal: controller.signal,
    });
    const body: any = await mlRes.json().catch(() => ({}));
    if (!mlRes.ok) {
      res.status(mlRes.status >= 400 && mlRes.status < 500 ? mlRes.status : 502).json({
        success: false,
        error: { message: body?.detail || `ML voice NLP returned HTTP ${mlRes.status}` },
      });
      return;
    }
    res.status(HttpStatus.OK).json({ success: true, data: body });
  } catch (err: any) {
    logger.warn(`[VOICE_PROXY] ML /triage/voice error: ${err.message}`);
    res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
      success: false,
      error: { message: 'ML voice triage service unavailable' },
    });
  } finally {
    clearTimeout(timeout);
  }
};

export const submitDeduplicatedSOS = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const parsed = reportPublicSOSSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const { emergencyType, location, description, reporterContact, patientInfo, idempotencyKey } = parsed.data;

  // Enforce South India geofence (TS, AP, KA, TN, KL, PY)
  if (!isInSouthIndia(location.latitude, location.longitude)) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: {
        message: 'Location is outside the EVAKUATOR South India service zone (TS, AP, KA, TN, KL, PY).',
        code: 'OUT_OF_GEOFENCE',
      },
    });
    return;
  }

  // Check 200m / 10-min spatio-temporal cluster BEFORE creating/dispatching a duplicate ambulance
  const probeId = `PROBE-${Date.now()}`;
  const { sosAnchorRepository } = await import('../repositories/SOSAnchorRepository');
  const { incidentRepository } = await import('../repositories/IncidentRepository');
  const windowStart = new Date(Date.now() - 10 * 60 * 1000);
  const nearby = await sosAnchorRepository.findWithinRadiusWindow(location.latitude, location.longitude, 200, windowStart, 20);
  const activeStatuses = ['REPORTED', 'DISPATCHED', 'PARAMEDIC_EN_ROUTE', 'PATIENT_PICKED_UP', 'TRANSPORTING', 'ARRIVED_AT_HOSPITAL'];
  let activeOriginal: any = null;
  for (const anchor of nearby.sort((a, b) => a.anchoredAt.getTime() - b.anchoredAt.getTime())) {
    const orig = await incidentRepository.findById(anchor.incidentId);
    if (orig && activeStatuses.includes(orig.status)) {
      activeOriginal = { orig, anchor };
      break;
    }
  }

  if (activeOriginal && probeId) {
    const updated = await sosAnchorRepository.incrementWitness(activeOriginal.anchor.id, 1);
    const R = 6371e3;
    const rad = Math.PI / 180;
    const dLat = (location.latitude - activeOriginal.anchor.lat) * rad;
    const dLon = (location.longitude - activeOriginal.anchor.lon) * rad;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(location.latitude * rad) * Math.cos(activeOriginal.anchor.lat * rad) * Math.sin(dLon / 2) ** 2;
    const distanceMeters = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));

    const dispatchSummary = await dispatchSummaryService.buildSummary(activeOriginal.orig.id, { recordAlert: false });
    const latestIncident = (await incidentRepository.findById(activeOriginal.orig.id)) || activeOriginal.orig;

    res.status(HttpStatus.CREATED).json({
      success: true,
      data: {
        incident: latestIncident,
        dispatchSummary,
        dedup: {
          action: 'DUPLICATE',
          incidentId: activeOriginal.orig.id,
          anchorId: activeOriginal.anchor.id,
          duplicateOfId: activeOriginal.orig.id,
          witnessCount: updated?.witnessCount ?? activeOriginal.anchor.witnessCount + 1,
          distanceMeters,
        },
      },
    });
    return;
  }

  const created = await incidentService.createPublicSOSIncident({
    emergencyType,
    location,
    description,
    reporterContact,
    citizenUserId: req.user?.id,
    patientInfo,
    idempotencyKey,
  });

  const dedup = await deduplicationService.processSOS({
    id: created.incident.id,
    latitude: location.latitude,
    longitude: location.longitude,
    createdAt: created.incident.createdAt,
  });

  // Ensure auto-dispatch completes before returning SOS confirmation so citizen sees
  // assigned ambulance registration, callsign, distance/ETA, hospital bed hold, outbound alert & route polyline.
  await autoDispatchService.waitForPendingDispatches();
  const refreshedIncident = (await incidentRepository.findById(created.incident.id)) || created.incident;
  if (!refreshedIncident.assignedAmbulanceId) {
    await autoDispatchService.executeAutoDispatch(created.incident.id);
  }
  const finalIncident = (await incidentRepository.findById(created.incident.id)) || refreshedIncident;
  const dispatchSummary = await dispatchSummaryService.buildSummary(created.incident.id, { recordAlert: true });

  res.status(HttpStatus.CREATED).json({
    success: true,
    data: { ...created, incident: finalIncident, dedup, dispatchSummary },
  });
};

export const confirmBedHold = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { holdId } = req.params;
  const hold = await reservationRepository.getBedHold(holdId);
  if (!hold) {
    res.status(HttpStatus.NOT_FOUND).json({
      success: false,
      error: { message: `Bed hold '${holdId}' not found` },
    });
    return;
  }

  const hasAccess = await AuthorizationService.canAccessHospital(req.user!, hold.hospitalId);
  if (!hasAccess) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Unauthorized to confirm bed hold for this hospital' },
    });
    return;
  }

  const confirmed = await reservationRepository.confirmBedHold(holdId);
  webSocketManager.broadcastBedHoldUpdated({ ...confirmed, hospitalId: confirmed.hospitalId });
  res.status(HttpStatus.OK).json({ success: true, data: confirmed });
};

export const divertBedHold = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { holdId } = req.params;
  const parsed = divertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const hold = await reservationRepository.getBedHold(holdId);
  if (!hold) {
    res.status(HttpStatus.NOT_FOUND).json({
      success: false,
      error: { message: `Bed hold '${holdId}' not found` },
    });
    return;
  }

  const hasAccess = await AuthorizationService.canAccessHospital(req.user!, hold.hospitalId);
  if (!hasAccess) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Unauthorized to divert bed hold for this hospital' },
    });
    return;
  }

  const released = await reservationRepository.releaseBedHold(holdId, 'REJECTED');
  webSocketManager.broadcastBedHoldUpdated({ ...released, hospitalId: released.hospitalId });

  const reroute = await autoDispatchService.executeAutoReroute(
    hold.incidentId,
    hold.hospitalId,
    parsed.data.reason
  );

  res.status(HttpStatus.OK).json({ success: true, data: { hold: released, reroute } });
};

export const submitPreAuth = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const parsed = preAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const scheme = (parsed.data.scheme || parsed.data.type)!;
  const hasAccess = await AuthorizationService.canAccessIncident(req.user!, parsed.data.incidentId);
  if (!hasAccess) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Unauthorized to request pre-authorization for this incident' },
    });
    return;
  }

  const result = preAuthService.preClear({
    incidentId: parsed.data.incidentId,
    patientId: parsed.data.patientId || `PAT-${parsed.data.incidentId}`,
    scheme,
    amountInr: parsed.data.amountInr ?? parsed.data.amount,
  });

  await auditService.logEvent({
    who: req.user!.id,
    what: `Pre-authorization ${scheme} evaluated: ${result.status} (${result.referenceId})`,
    source: 'PARAMEDIC_TEAM',
    action: 'PREAUTH_EVALUATED',
    result: 'SUCCESS',
    incidentId: parsed.data.incidentId,
    metadata: { scheme, status: result.status, referenceId: result.referenceId, erPrepChecklist: result.erPrepChecklist },
  });

  webSocketManager.broadcastPreAuthUpdated({ ...result });
  res.status(HttpStatus.OK).json({ success: true, data: result });
};

export const createSbarPacket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const parsed = sbarCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const hasAccess = await AuthorizationService.canAccessIncident(req.user!, parsed.data.incidentId);
  if (!hasAccess) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Unauthorized to create SBAR handoff for this incident' },
    });
    return;
  }

  const paramedicId = parsed.data.paramedicId || req.user!.id;
  const packet = sbarHandoffService.createPacket({
    id: parsed.data.id || `SBAR-${Date.now()}`,
    incidentId: parsed.data.incidentId,
    situation: parsed.data.situation || parsed.data.content || 'Emergency transfer',
    background: parsed.data.background || 'Pre-hospital assessment recorded',
    assessment: parsed.data.assessment || 'NEWS2 & vitals attached',
    recommendation: parsed.data.recommendation || 'Immediate ER trauma team handoff',
    paramedicId,
  });
  const signed = sbarHandoffService.paramedicSign(packet.id, paramedicId);

  await auditService.logEvent({
    who: req.user!.id,
    what: `Created & signed SBAR handoff packet ${signed.id} (sha256=${signed.hash.slice(0, 12)}...)`,
    source: 'PARAMEDIC_TEAM',
    action: 'SBAR_CREATED',
    result: 'SUCCESS',
    incidentId: signed.incidentId,
    metadata: { packetId: signed.id, sha256: signed.hash, prevHash: signed.prevHash },
  });

  res.status(HttpStatus.CREATED).json({
    success: true,
    data: { ...signed, sha256: signed.hash },
  });
};

export const verifySbarPacket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { sbarId } = req.params;
  const parsed = sbarVerifySchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const packet = sbarHandoffService.getPacket(sbarId);
  if (!packet) {
    res.status(HttpStatus.NOT_FOUND).json({
      success: false,
      error: { message: `SBAR packet '${sbarId}' not found` },
    });
    return;
  }

  const hasAccess = await AuthorizationService.canAccessIncident(req.user!, packet.incidentId);
  if (!hasAccess) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Unauthorized to verify SBAR handoff for this incident' },
    });
    return;
  }

  const chainValid = sbarHandoffService.verifyChain(sbarId);
  const hashMatch = parsed.data.hash ? packet.hash === parsed.data.hash : true;
  const valid = chainValid && hashMatch;

  let finalPacket = packet;
  if (valid && (req.user!.role === 'HOSPITAL' || req.user!.role === 'ADMIN') && !packet.erSignedAt) {
    finalPacket = sbarHandoffService.erSign(sbarId, parsed.data.erClinicianId || req.user!.id);
  }

  if (valid) {
    webSocketManager.broadcastSbarVerified({ packetId: sbarId, incidentId: packet.incidentId });
  }

  res.status(HttpStatus.OK).json({
    success: true,
    data: { valid, chainValid, hashMatch, packet: finalPacket, sha256: finalPacket.hash },
  });
};

export const syncOfflineQueue = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const parsed = offlineSyncSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(HttpStatus.BAD_REQUEST).json({
      success: false,
      error: { message: 'Validation failed', details: parsed.error.issues },
    });
    return;
  }

  const results = parsed.data.entries.map((entry) => ({
    deviceId: entry.deviceId,
    idempotencyKey: entry.idempotencyKey,
    ...offlineSyncService.replay({
      deviceId: entry.deviceId,
      idempotencyKey: entry.idempotencyKey,
      payload: entry.payload ?? {},
      checksum: entry.checksum,
      type: entry.type,
    }),
  }));

  res.status(HttpStatus.OK).json({
    success: true,
    data: { results, acceptedCount: results.filter((r) => r.accepted).length },
  });
};

export const searchSouthIndiaPlaces = async (req: Request, res: Response): Promise<void> => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    res.status(HttpStatus.OK).json({ success: true, data: [] });
    return;
  }

  const results: Array<{
    name: string;
    label: string;
    state: string;
    latitude: number;
    longitude: number;
    source: 'NOMINATIM' | 'POSTGIS_PLACE' | 'POSTGIS_HOSPITAL';
  }> = [];
  const seen = new Set<string>();
  const pushUnique = (item: (typeof results)[number]) => {
    if (!isInSouthIndia(item.latitude, item.longitude)) return;
    const key = `${Math.round(item.latitude * 250)}:${Math.round(item.longitude * 250)}:${item.name.toLowerCase().slice(0, 14)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  // 1. Live Nominatim South India bounded search (handles pincodes, suburbs, areas, landmarks)
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const nomUrl =
        `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6` +
        `&countrycodes=in&viewbox=73.95,19.95,84.85,8.05&bounded=1&q=${encodeURIComponent(q)}`;
      const nomRes = await fetch(nomUrl, {
        headers: { 'User-Agent': 'EVAKUATOR-108-EMS-Sim/1.0' },
        signal: controller.signal,
      });
      if (nomRes.ok) {
        const rows: any[] = await nomRes.json();
        for (const r of rows) {
          const lat = parseFloat(r.lat);
          const lon = parseFloat(r.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const st = r.address?.state || 'South India';
          const shortName = r.name || r.display_name?.split(',')[0] || q;
          pushUnique({
            name: shortName,
            label: r.display_name || shortName,
            state: st,
            latitude: lat,
            longitude: lon,
            source: 'NOMINATIM',
          });
        }
      }
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Graceful local PostGIS fallback below
  }

  // 2. Local PostGIS OSM places (cities, towns, suburbs, neighbourhoods)
  if (dbService.isDbConnected()) {
    try {
      const pattern = `%${q}%`;
      const places = await prisma.$queryRaw<
        Array<{ name: string; kind: string; state: string; district: string | null; latitude: number; longitude: number }>
      >`
        SELECT name, kind, state, district, latitude, longitude
        FROM south_india_places
        WHERE lower(name) LIKE lower(${pattern})
        ORDER BY CASE kind WHEN 'city' THEN 1 WHEN 'town' THEN 2 WHEN 'suburb' THEN 3 ELSE 4 END, length(name) ASC
        LIMIT 6;
      `;
      for (const p of places) {
        pushUnique({
          name: p.name,
          label: [p.name, p.district, p.state].filter(Boolean).join(', '),
          state: p.state,
          latitude: Number(p.latitude),
          longitude: Number(p.longitude),
          source: 'POSTGIS_PLACE',
        });
      }
    } catch {
      // Table optional if ingest hasn't run
    }
  }

  // 3. Local PostGIS real OSM hospitals
  try {
    const hosps = await hospitalRepository.searchByName(q, 5);
    for (const h of hosps) {
      pushUnique({
        name: h.name,
        label: `${h.name}${h.location.address ? `, ${h.location.address}` : ''}`,
        state: 'Hospital',
        latitude: h.location.latitude,
        longitude: h.location.longitude,
        source: 'POSTGIS_HOSPITAL',
      });
    }
  } catch {
    // Ignore
  }

  res.status(HttpStatus.OK).json({
    success: true,
    data: results.slice(0, 10),
  });
};

export const getMyCitizenIncidents = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(HttpStatus.UNAUTHORIZED).json({
      success: false,
      error: { message: 'Authentication required' },
    });
    return;
  }

  const records = await prisma.emergencyIncident.findMany({
    where: { citizenUserId: userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { patients: true },
  });

  const enriched = await Promise.all(
    records.map(async (r) => {
      const dispatchSummary = await dispatchSummaryService.buildSummary(r.id, { recordAlert: false });
      return {
        id: r.id,
        emergencyType: r.emergencyType,
        priority: r.priority,
        status: r.status,
        alsRequired: r.alsRequired,
        location: { latitude: r.latitude, longitude: r.longitude, address: r.address || undefined },
        description: r.description,
        reporterContact: r.reporterContact || undefined,
        assignedAmbulanceId: r.assignedAmbulanceId || undefined,
        destinationHospitalId: r.destinationHospitalId || undefined,
        citizenUserId: r.citizenUserId || undefined,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        patients: r.patients,
        dispatchSummary,
      };
    })
  );

  res.status(HttpStatus.OK).json({
    success: true,
    data: enriched,
  });
};

export const getMyCitizenIncidentById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const record = await prisma.emergencyIncident.findUnique({
    where: { id },
    include: { patients: true },
  });

  if (!record) {
    res.status(HttpStatus.NOT_FOUND).json({
      success: false,
      error: { message: `Incident '${id}' not found` },
    });
    return;
  }

  if (req.user?.role !== 'ADMIN' && record.citizenUserId !== req.user?.id) {
    res.status(HttpStatus.FORBIDDEN).json({
      success: false,
      error: { message: 'Forbidden: you do not have permission to view this incident.' },
    });
    return;
  }

  const dispatchSummary = await dispatchSummaryService.buildSummary(record.id, { recordAlert: false });

  res.status(HttpStatus.OK).json({
    success: true,
    data: {
      id: record.id,
      emergencyType: record.emergencyType,
      priority: record.priority,
      status: record.status,
      alsRequired: record.alsRequired,
      location: { latitude: record.latitude, longitude: record.longitude, address: record.address || undefined },
      description: record.description,
      reporterContact: record.reporterContact || undefined,
      assignedAmbulanceId: record.assignedAmbulanceId || undefined,
      destinationHospitalId: record.destinationHospitalId || undefined,
      citizenUserId: record.citizenUserId || undefined,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      patients: record.patients,
      dispatchSummary,
    },
  });
};
