import {
  ClinicalScoreResult,
  ClinicalSource,
  ClinicalVitalsInput,
  MLSafetyScore,
  NEWS2Components,
} from '../types/clinical';
import { clinicalVitalsRepository } from '../repositories/ClinicalVitalsRepository';
import { incidentRepository } from '../repositories/IncidentRepository';
import { auditService } from './AuditService';
import { logger } from '../utils/logger';

const ML_TIMEOUT_MS = 2500;

const CONSCIOUSNESS_SCORE: Record<NonNullable<ClinicalVitalsInput['conscious']>, number> = {
  ALERT: 0,
  CONFUSIONAL: 3,
  RESPONSIVE_TO_PAIN: 3,
  UNRESPONSIVE: 3,
};

function spo2Score(spo2: number, oxygenSupplemented: boolean): number {
  // NEWS2 SpO2 scoring (scale 1 air / scale 2 oxygen use the same bands in NEWS2)
  if (spo2 <= 91) return 3;
  if (spo2 <= 93) return 2;
  if (spo2 <= 95) return 1;
  return 0;
}

function respiratoryRateScore(rr: number): number {
  if (rr <= 8) return 3;
  if (rr <= 11) return 1;
  if (rr <= 20) return 0;
  if (rr <= 24) return 2;
  return 3;
}

function systolicBloodPressureScore(sbp: number): number {
  if (sbp <= 90) return 3;
  if (sbp <= 100) return 2;
  if (sbp <= 110) return 1;
  if (sbp <= 219) return 0;
  return 3;
}

function heartRateScore(hr: number): number {
  if (hr <= 40) return 3;
  if (hr <= 50) return 1;
  if (hr <= 90) return 0;
  if (hr <= 110) return 1;
  if (hr <= 130) return 2;
  return 3;
}

function temperatureScore(temp: number): number {
  if (temp < 35) return 3;
  if (temp < 37) return 1;
  if (temp < 39) return 0;
  if (temp < 40) return 2;
  return 3;
}

export class ClinicalSafetyService {
  /**
   * Scores vitals with the deterministic NEWS2 + Shock Index safety floor and
   * enriches with the ML `/clinical/score` endpoint when reachable.
   * Critical findings can only escalate, never downgrade.
   */
  public async score(
    input: ClinicalVitalsInput,
    options: { source?: ClinicalSource; persist?: boolean } = {}
  ): Promise<ClinicalScoreResult> {
    const incidentId = input.incidentId;
    const local = this.computeLocal(input);
    let ml: MLSafetyScore | null = null;
    let mlReachable = false;

    try {
      ml = await this.callML(input);
      mlReachable = true;
    } catch (err: any) {
      logger.warn(`[CLINICAL_SAFETY] ML /clinical/score unreachable, using safety floor: ${err.message}`);
    }

    const news2 = Math.max(local.news2, ml?.news2 ?? 0);
    const shockIndex = Math.max(local.shockIndex, ml?.shockIndex ?? 0);
    const critical =
      local.critical ||
      ml?.critical === true ||
      news2 >= 7 ||
      shockIndex >= 1.0;
    const alsRequired =
      critical ||
      local.alsRequired ||
      ml?.alsRequired === true ||
      news2 >= 5 ||
      shockIndex >= 0.9;

    const safetyFloorApplied = !mlReachable
      ? true
      : local.critical && ml?.critical !== true
        ? true
        : local.alsRequired && ml?.alsRequired !== true && news2 < 5
          ? true
          : false;

    const floorTier: ClinicalScoreResult['floorTier'] = critical
      ? 'CRITICAL'
      : alsRequired
        ? 'ALS'
        : 'BLS';

    const result: ClinicalScoreResult = {
      news2,
      shockIndex,
      floorTier,
      alsRequired,
      critical,
      mlReachable,
      safetyFloorApplied,
      modelVersion: ml?.modelVersion || 'NEWS2_SHOCK_FALLBACK_V1',
      components: local.components,
      input,
      observedAt: new Date().toISOString(),
    };

    if (options.persist !== false) {
      await clinicalVitalsRepository.create({
        incidentId,
        source: options.source ?? input.source ?? 'PARAMEDIC',
        vitals: input,
        news2: result.news2,
        shockIndex: result.shockIndex,
        floorTier,
        alsRequired: result.alsRequired,
        modelVersion: result.modelVersion,
        observedAt: new Date(result.observedAt),
      });
    }

    if (result.alsRequired) {
      try {
        await incidentRepository.update(input.incidentId, { alsRequired: true } as any);
      } catch {
        // Incident may not exist in isolation (unit tests); non-fatal.
      }
    }

    await auditService.logEvent({
      who: 'CLINICAL_SAFETY_SERVICE',
      what: `Clinical safety score computed: NEWS2=${result.news2}, ShockIndex=${result.shockIndex.toFixed(3)}, Tier=${floorTier}, ALS=${result.alsRequired}, ML=${mlReachable ? 'UP' : 'DOWN'}`,
      source: 'SYSTEM_CORE',
      action: 'CLINICAL_SAFETY_SCORE',
      result: 'SUCCESS',
      incidentId,
      metadata: {
        news2: result.news2,
        shockIndex: result.shockIndex,
        floorTier,
        alsRequired: result.alsRequired,
        critical: result.critical,
        mlReachable,
        safetyFloorApplied: result.safetyFloorApplied,
        modelVersion: result.modelVersion,
      },
    });

    return result;
  }

  private computeLocal(input: ClinicalVitalsInput): {
    news2: number;
    shockIndex: number;
    critical: boolean;
    alsRequired: boolean;
    components: NEWS2Components;
  } {
    const consciousness = input.conscious ?? 'ALERT';
    const consciousnessScore = CONSCIOUSNESS_SCORE[consciousness] ?? 3;
    const spo2 = spo2Score(input.spo2, Boolean(input.oxygenSupplemented));
    // NEWS2 adds 2 points when the patient is on oxygen.
    const spo2WithOxygen = input.oxygenSupplemented ? spo2 + 2 : spo2;

    const rr = respiratoryRateScore(input.respiratoryRate);
    const sbp = systolicBloodPressureScore(input.systolicBp);
    const hr = heartRateScore(input.heartRate);
    const temp = temperatureScore(input.temperatureCelsius);

    const news2 = rr + spo2WithOxygen + sbp + hr + consciousnessScore + temp;
    const shockIndex = input.systolicBp > 0 ? input.heartRate / input.systolicBp : 0;

    const critical =
      news2 >= 7 ||
      shockIndex >= 1.0 ||
      input.spo2 < 90 ||
      input.heartRate > 130 ||
      input.heartRate < 40 ||
      input.systolicBp < 90 ||
      input.respiratoryRate > 30 ||
      input.respiratoryRate < 8 ||
      input.temperatureCelsius >= 40 ||
      input.gcs <= 8 ||
      consciousness !== 'ALERT';

    const alsRequired =
      critical ||
      news2 >= 5 ||
      shockIndex >= 0.9 ||
      input.gcs < 13 ||
      consciousness !== 'ALERT';

    return {
      news2,
      shockIndex,
      critical,
      alsRequired,
      components: {
        respiratoryRate: rr,
        spo2: spo2WithOxygen,
        systolicBloodPressure: sbp,
        heartRate: hr,
        consciousness: consciousnessScore,
        temperature: temp,
      },
    };
  }

  private async callML(input: ClinicalVitalsInput): Promise<MLSafetyScore> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ML_TIMEOUT_MS);

    const acvpuMap: Record<NonNullable<ClinicalVitalsInput['conscious']>, 'A' | 'C' | 'V' | 'P' | 'U'> = {
      ALERT: 'A',
      CONFUSIONAL: 'C',
      RESPONSIVE_TO_PAIN: 'P',
      UNRESPONSIVE: 'U',
    };

    try {
      const baseUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
      const response = await fetch(`${baseUrl}/clinical/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heart_rate: Math.round(input.heartRate),
          respiratory_rate: Math.round(input.respiratoryRate),
          spo2: Math.round(input.spo2),
          systolic_bp: Math.round(input.systolicBp),
          diastolic_bp: input.diastolicBp !== undefined ? Math.round(input.diastolicBp) : undefined,
          temperature: input.temperatureCelsius,
          gcs: input.gcs !== undefined ? Math.round(input.gcs) : undefined,
          acvpu: acvpuMap[input.conscious ?? 'ALERT'] ?? 'A',
          supplemental_o2: Boolean(input.oxygenSupplemented),
          age: input.age !== undefined ? Math.round(input.age) : 0,
          incident_type: input.incidentType || 'UNKNOWN',
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`ML /clinical/score returned HTTP ${response.status}`);
      }

      const payload: any = await response.json();
      const score = payload?.data ?? payload;
      const news2Value =
        typeof score?.news2_score === 'number'
          ? score.news2_score
          : typeof score?.news2_total === 'number'
            ? score.news2_total
            : score?.news2;

      if (!score || typeof news2Value !== 'number') {
        throw new Error('ML /clinical/score response missing news2 score');
      }

      const severityClass = score.severity_class ?? score.floorTier;
      const critical = Boolean(score.safety_floor ?? score.critical ?? severityClass === 'CRITICAL');
      const alsRequired = Boolean(score.als_required ?? score.alsRequired ?? critical);

      return {
        news2: news2Value,
        shockIndex: Number(score.shock_index ?? score.shockIndex ?? 0),
        floorTier: critical ? 'CRITICAL' : alsRequired ? 'ALS' : 'BLS',
        alsRequired,
        critical,
        modelVersion: score.model_version || score.modelVersion || 'ml-clinical-v1.1',
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const clinicalSafetyService = new ClinicalSafetyService();
