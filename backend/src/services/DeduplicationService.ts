import { LocationCoordinates } from '../types';
import { DedupResult, DedupSOSInput, SOSAnchorRecord } from '../types/dedup';
import { sosAnchorRepository } from '../repositories/SOSAnchorRepository';
import { incidentRepository } from '../repositories/IncidentRepository';
import { auditService } from './AuditService';

const RADIUS_METERS = 200;
const WINDOW_SECONDS = 10 * 60;
const ACTIVE_STATUSES = ['REPORTED', 'DISPATCHED', 'PARAMEDIC_EN_ROUTE', 'PATIENT_PICKED_UP', 'TRANSPORTING', 'ARRIVED_AT_HOSPITAL'];

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function geohash7(lat: number, lon: number): string {
  // Compact geohash-7 (~150m cells); deterministic and index-friendly.
  const base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
  let even = true;
  let bits = 0;
  let value = 0;
  const minLat = -90, maxLat = 90, minLon = -180, maxLon = 180;
  let latMin = minLat, latMax = maxLat, lonMin = minLon, lonMax = maxLon;
  let hash = '';

  for (let i = 0; i < 7 * 5; i++) {
    if (even) {
      const mid = (lonMin + lonMax) / 2;
      if (lon >= mid) { value |= 1 << bits; lonMin = mid; } else { lonMax = mid; }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) { value |= 1 << bits; latMin = mid; } else { latMax = mid; }
    }
    bits++;
    if (bits === 5) {
      hash += base32[value];
      value = 0;
      bits = 0;
    }
    even = !even;
  }
  return hash;
}

export class DeduplicationService {
  private readonly radiusMeters: number;
  private readonly windowSeconds: number;

  constructor(options: { radiusMeters?: number; windowSeconds?: number } = {}) {
    this.radiusMeters = options.radiusMeters ?? RADIUS_METERS;
    this.windowSeconds = options.windowSeconds ?? WINDOW_SECONDS;
  }

  /**
   * Clusters a bystander SOS report with the nearest active incident inside the
   * 200m / 10-minute spatio-temporal window. Duplicate reports are anchored to
   * the original incident and increment the anchor witnessCount.
   */
  public async processSOS(input: DedupSOSInput, now: Date = new Date()): Promise<DedupResult> {
    const reportTime = input.createdAt ? new Date(input.createdAt) : now;
    const windowStart = new Date(reportTime.getTime() - this.windowSeconds * 1000);
    const cellKey = geohash7(input.latitude, input.longitude);

    // Idempotency: a report that already has an anchor is not counted twice.
    const existingAnchors = await sosAnchorRepository.findByIncidentId(input.id);
    if (existingAnchors.length > 0) {
      const anchor = existingAnchors[0];
      return {
        action: 'EXISTING',
        incidentId: input.id,
        anchorId: anchor.id,
        duplicateOfId: anchor.duplicateOfId,
        witnessCount: anchor.witnessCount,
      };
    }

    const candidates = await sosAnchorRepository.findWithinRadiusWindow(
      input.latitude,
      input.longitude,
      this.radiusMeters,
      windowStart,
      100
    );

    // Oldest active anchor first: the original incident wins the clustering.
    const ordered = candidates
      .filter((a) => a.anchoredAt <= reportTime)
      .sort((a, b) => a.anchoredAt.getTime() - b.anchoredAt.getTime());

    for (const anchor of ordered) {
      const original = await incidentRepository.findById(anchor.incidentId);
      if (!original || !ACTIVE_STATUSES.includes(original.status)) continue;

      const distanceMeters = haversineMeters(
        input.latitude,
        input.longitude,
        anchor.lat,
        anchor.lon
      );
      const ageSeconds = Math.max(0, Math.round((reportTime.getTime() - anchor.anchoredAt.getTime()) / 1000));

      const duplicateAnchor = await sosAnchorRepository.create({
        incidentId: input.id,
        lat: input.latitude,
        lon: input.longitude,
        cellKey,
        duplicateOfId: anchor.incidentId,
        witnessCount: 1,
        anchoredAt: reportTime,
      });

      const updatedOriginal = await sosAnchorRepository.incrementWitness(anchor.id, 1);
      const witnessCount = updatedOriginal?.witnessCount ?? anchor.witnessCount + 1;

      const auditEntry = await auditService.logEvent({
        who: 'DEDUPLICATION_SERVICE',
        what: `Duplicate bystander SOS ${input.id} clustered into active incident ${anchor.incidentId} (${distanceMeters}m, ${ageSeconds}s old)`,
        source: 'PUBLIC_SOS',
        action: 'DEDUPLICATE_SOS',
        result: 'SUCCESS',
        incidentId: anchor.incidentId,
        metadata: {
          duplicateIncidentId: input.id,
          duplicateAnchorId: duplicateAnchor.id,
          originalAnchorId: anchor.id,
          distanceMeters,
          ageSeconds,
          windowSeconds: this.windowSeconds,
          radiusMeters: this.radiusMeters,
          witnessCount,
          cellKey,
        },
      });

      return {
        action: 'DUPLICATE',
        incidentId: input.id,
        anchorId: duplicateAnchor.id,
        duplicateOfId: anchor.incidentId,
        witnessCount,
        distanceMeters,
        ageSeconds,
        auditEntry: { id: auditEntry.id, action: auditEntry.action, result: auditEntry.result },
      };
    }

    const newAnchor = await sosAnchorRepository.create({
      incidentId: input.id,
      lat: input.latitude,
      lon: input.longitude,
      cellKey,
      witnessCount: 1,
      anchoredAt: reportTime,
    });

    const auditEntry = await auditService.logEvent({
      who: 'DEDUPLICATION_SERVICE',
      what: `New bystander SOS ${input.id} anchored as active incident (${this.radiusMeters}m / ${this.windowSeconds}s window)`,
      source: 'PUBLIC_SOS',
      action: 'DEDUPLICATE_NEW_SOS',
      result: 'SUCCESS',
      incidentId: input.id,
      metadata: {
        anchorId: newAnchor.id,
        cellKey,
        radiusMeters: this.radiusMeters,
        windowSeconds: this.windowSeconds,
      },
    });

    return {
      action: 'NEW',
      incidentId: input.id,
      anchorId: newAnchor.id,
      witnessCount: 1,
      auditEntry: { id: auditEntry.id, action: auditEntry.action, result: auditEntry.result },
    };
  }

  /** Convenience wrapper returning the original incident ID when a duplicate is found. */
  public async findDuplicateIncident(input: DedupSOSInput, now: Date = new Date()): Promise<string | null> {
    const result = await this.processSOS(input, now);
    return result.action === 'DUPLICATE' ? result.duplicateOfId ?? result.incidentId : null;
  }

  public async getAnchor(incidentId: string): Promise<SOSAnchorRecord | null> {
    const anchors = await sosAnchorRepository.findByIncidentId(incidentId);
    return anchors[0] ?? null;
  }
}

export const deduplicationService = new DeduplicationService();
