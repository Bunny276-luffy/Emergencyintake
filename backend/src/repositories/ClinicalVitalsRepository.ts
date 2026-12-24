import { prisma, dbService } from '../config/database';
import { ClinicalSource, ClinicalVitalsInput } from '../types/clinical';

export interface ClinicalVitalsRecord {
  id: string;
  incidentId: string;
  source: ClinicalSource;
  vitals: ClinicalVitalsInput;
  news2: number;
  shockIndex: number;
  floorTier: string;
  alsRequired: boolean;
  modelVersion: string;
  observedAt: Date;
}

export class ClinicalVitalsRepository {
  private fallbackStore = new Map<string, ClinicalVitalsRecord>();
  private idCounter = 1;

  public async create(record: Omit<ClinicalVitalsRecord, 'id'>): Promise<ClinicalVitalsRecord> {
    const id = `VITALS-${Date.now()}-${this.idCounter++}`;
    const full: ClinicalVitalsRecord = { id, ...record };

    if (dbService.isDbConnected()) {
      try {
        const created = await prisma.clinicalVitalsObservation.create({
          data: {
            id,
            incidentId: full.incidentId,
            source: full.source,
            vitals: full.vitals as any,
            news2: full.news2,
            shockIndex: full.shockIndex,
            floorTier: full.floorTier,
            alsRequired: full.alsRequired,
            modelVersion: full.modelVersion,
            observedAt: full.observedAt,
          },
        });
        const mapped: ClinicalVitalsRecord = {
          id: created.id,
          incidentId: created.incidentId,
          source: created.source as ClinicalSource,
          vitals: created.vitals as unknown as ClinicalVitalsInput,
          news2: created.news2 ?? 0,
          shockIndex: created.shockIndex ?? 0,
          floorTier: created.floorTier ?? 'BLS',
          alsRequired: created.alsRequired,
          modelVersion: created.modelVersion ?? 'unknown',
          observedAt: created.observedAt,
        };
        this.fallbackStore.set(mapped.id, mapped);
        return mapped;
      } catch {
        // Fall through
      }
    }

    this.fallbackStore.set(id, full);
    return full;
  }

  public async findByIncidentId(incidentId: string): Promise<ClinicalVitalsRecord[]> {
    if (dbService.isDbConnected()) {
      try {
        const records = await prisma.clinicalVitalsObservation.findMany({
          where: { incidentId },
          orderBy: { observedAt: 'desc' },
        });
        return records.map((r) => this.map(r));
      } catch {
        // Fallback
      }
    }
    return Array.from(this.fallbackStore.values())
      .filter((r) => r.incidentId === incidentId)
      .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
  }

  public async findLatest(incidentId: string): Promise<ClinicalVitalsRecord | null> {
    const records = await this.findByIncidentId(incidentId);
    return records[0] || null;
  }

  private map(record: any): ClinicalVitalsRecord {
    return {
      id: record.id,
      incidentId: record.incidentId,
      source: record.source as ClinicalSource,
      vitals: record.vitals as unknown as ClinicalVitalsInput,
      news2: record.news2 ?? 0,
      shockIndex: record.shockIndex ?? 0,
      floorTier: record.floorTier ?? 'BLS',
      alsRequired: record.alsRequired,
      modelVersion: record.modelVersion ?? 'unknown',
      observedAt: record.observedAt instanceof Date ? record.observedAt : new Date(record.observedAt),
    };
  }
}

export const clinicalVitalsRepository = new ClinicalVitalsRepository();
