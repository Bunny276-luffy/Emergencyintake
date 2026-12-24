import { prisma, dbService } from '../config/database';
import { SOSAnchorRecord } from '../types/dedup';

export class SOSAnchorRepository {
  private fallbackStore = new Map<string, SOSAnchorRecord>();
  private idCounter = 1;

  public async create(input: Omit<SOSAnchorRecord, 'id' | 'anchoredAt'> & { anchoredAt?: Date }): Promise<SOSAnchorRecord> {
    const id = `SOSA-${Date.now()}-${this.idCounter++}`;
    const anchoredAt = input.anchoredAt ?? new Date();
    const record: SOSAnchorRecord = {
      id,
      incidentId: input.incidentId,
      lat: input.lat,
      lon: input.lon,
      cellKey: input.cellKey,
      anchoredAt,
      duplicateOfId: input.duplicateOfId,
      witnessCount: input.witnessCount ?? 1,
    };

    if (dbService.isDbConnected()) {
      try {
        const created = await prisma.sOSAnchor.create({
          data: {
            id,
            incidentId: record.incidentId,
            lat: record.lat,
            lon: record.lon,
            cellKey: record.cellKey,
            anchoredAt,
            duplicateOfId: record.duplicateOfId,
            witnessCount: record.witnessCount,
          },
        });
        const mapped: SOSAnchorRecord = {
          id: created.id,
          incidentId: created.incidentId,
          lat: created.lat,
          lon: created.lon,
          cellKey: created.cellKey,
          anchoredAt: created.anchoredAt,
          duplicateOfId: created.duplicateOfId ?? undefined,
          witnessCount: created.witnessCount,
        };
        this.fallbackStore.set(mapped.id, mapped);
        return mapped;
      } catch {
        // Fall through to in-memory store
      }
    }

    this.fallbackStore.set(id, record);
    return record;
  }

  public async findById(id: string): Promise<SOSAnchorRecord | null> {
    if (dbService.isDbConnected()) {
      try {
        const record = await prisma.sOSAnchor.findUnique({ where: { id } });
        if (record) return this.map(record);
      } catch {
        // Fallback
      }
    }
    return this.fallbackStore.get(id) || null;
  }

  public async findByIncidentId(incidentId: string): Promise<SOSAnchorRecord[]> {
    if (dbService.isDbConnected()) {
      try {
        const records = await prisma.sOSAnchor.findMany({ where: { incidentId }, orderBy: { anchoredAt: 'desc' } });
        return records.map((r) => this.map(r));
      } catch {
        // Fallback
      }
    }
    return Array.from(this.fallbackStore.values())
      .filter((a) => a.incidentId === incidentId)
      .sort((a, b) => b.anchoredAt.getTime() - a.anchoredAt.getTime());
  }

  /**
   * Returns anchors inside the spatio-temporal window (inclusive), newest first.
   */
  public async findWithinRadiusWindow(
    latitude: number,
    longitude: number,
    radiusMeters: number,
    windowStart: Date,
    limit = 50
  ): Promise<SOSAnchorRecord[]> {
    if (dbService.isDbConnected()) {
      try {
        const records = await prisma.sOSAnchor.findMany({
          where: { anchoredAt: { gte: windowStart } },
          orderBy: { anchoredAt: 'desc' },
          take: limit,
        });
        return records
          .map((r) => this.map(r))
          .filter((a) => this.haversine(latitude, longitude, a.lat, a.lon) <= radiusMeters);
      } catch {
        // Fallback
      }
    }

    return Array.from(this.fallbackStore.values())
      .filter((a) => a.anchoredAt >= windowStart)
      .filter((a) => this.haversine(latitude, longitude, a.lat, a.lon) <= radiusMeters)
      .sort((a, b) => a.anchoredAt.getTime() - b.anchoredAt.getTime());
  }

  public async incrementWitness(id: string, amount = 1): Promise<SOSAnchorRecord | null> {
    if (dbService.isDbConnected()) {
      try {
        const updated = await prisma.sOSAnchor.update({
          where: { id },
          data: { witnessCount: { increment: amount } },
        });
        return this.map(updated);
      } catch {
        // Fallback
      }
    }

    const existing = this.fallbackStore.get(id);
    if (!existing) return null;
    existing.witnessCount += amount;
    return { ...existing };
  }

  private map(record: any): SOSAnchorRecord {
    return {
      id: record.id,
      incidentId: record.incidentId,
      lat: record.lat,
      lon: record.lon,
      cellKey: record.cellKey,
      anchoredAt: record.anchoredAt instanceof Date ? record.anchoredAt : new Date(record.anchoredAt),
      duplicateOfId: record.duplicateOfId ?? undefined,
      witnessCount: record.witnessCount ?? 1,
    };
  }

  private haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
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
}

export const sosAnchorRepository = new SOSAnchorRepository();
