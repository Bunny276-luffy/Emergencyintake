import { IReservationRepository } from './index';
import { BedReservation, ReservationStatus } from '../types';
import {
  BedHoldCreationInput,
  BedHoldCreationResult,
  BedHoldRecord,
  BedHoldSweepResult,
} from '../types/bedHold';
import { prisma, dbService } from '../config/database';
import { hospitalRepository } from './HospitalRepository';
import { ReservationStatus as PrismaReservationStatus } from '@prisma/client';

const BED_HOLD_TTL_MS = 20 * 60 * 1000; // 20 minutes

export class ReservationRepository implements IReservationRepository {
  private fallbackStore = new Map<string, BedReservation>();
  private bedHoldStore = new Map<string, BedHoldRecord>();
  private idCounter = 1;
  private holdIdCounter = 1;

  public async findById(id: string): Promise<BedReservation | null> {
    if (dbService.isDbConnected()) {
      try {
        const record = await prisma.bedReservation.findUnique({ where: { id } });
        if (record) return this.mapToDomain(record);
      } catch (err: any) {
        if (err.code === 'P2003' || err.code === 'P2002' || err.code === 'P2025') {
          throw err;
        }
        // Fallback only if database connection drops
      }
    }
    return this.fallbackStore.get(id) || null;
  }

  public async findAll(filter?: Record<string, unknown>): Promise<BedReservation[]> {
    if (dbService.isDbConnected()) {
      try {
        const records = await prisma.bedReservation.findMany({
          where: filter ? (filter as any) : undefined,
        });
        return records.map((r) => this.mapToDomain(r));
      } catch (err: any) {
        if (err.code === 'P2003' || err.code === 'P2002' || err.code === 'P2025') {
          throw err;
        }
        // Fallback only if database connection drops
      }
    }
    let results = Array.from(this.fallbackStore.values());
    if (filter) {
      if (filter.hospitalId) results = results.filter((r) => r.hospitalId === filter.hospitalId);
      if (filter.incidentId) results = results.filter((r) => r.incidentId === filter.incidentId);
      if (filter.status) results = results.filter((r) => r.status === filter.status);
    }
    return results;
  }

  public async findByIncidentId(incidentId: string): Promise<BedReservation[]> {
    return this.findAll({ incidentId });
  }

  public async create(item: Partial<BedReservation>): Promise<BedReservation> {
    const id = item.id || `RESV-${Date.now()}-${this.idCounter++}`;
    const now = new Date();
    // Stage 2A: all new reservations carry a 20-minute TTL by default.
    const expires = item.expiresAt
      ? new Date(item.expiresAt)
      : new Date(now.getTime() + BED_HOLD_TTL_MS);

    const reservation: BedReservation = {
      id,
      incidentId: item.incidentId || '',
      hospitalId: item.hospitalId || '',
      bedType: (item.bedType as any) || 'EMERGENCY',
      status: (item.status as ReservationStatus) || 'PENDING',
      requestedAt: item.requestedAt || now.toISOString(),
      confirmedAt: item.confirmedAt,
      expiresAt: expires.toISOString(),
    };

    if (dbService.isDbConnected()) {
      try {
        const record = await prisma.bedReservation.create({
          data: {
            id: reservation.id,
            incidentId: reservation.incidentId,
            hospitalId: reservation.hospitalId,
            bedType: reservation.bedType,
            status: reservation.status as PrismaReservationStatus,
            requestedAt: new Date(reservation.requestedAt),
            confirmedAt: reservation.confirmedAt ? new Date(reservation.confirmedAt) : null,
            expiresAt: expires,
          },
        });
        const mapped = this.mapToDomain(record);
        this.fallbackStore.set(mapped.id, mapped);
        return mapped;
      } catch (err: any) {
        if (err.code === 'P2003' || err.code === 'P2002' || err.code === 'P2025') {
          throw err;
        }
        // Fallback only if database connection drops
      }
    }

    this.fallbackStore.set(id, reservation);
    return reservation;
  }

  /**
   * Atomically creates a PENDING bed reservation plus a 20-minute BedHold lock
   * and decrements the target bed count. ICU beds cannot be double-booked.
   */
  public async createWithHold(input: BedHoldCreationInput): Promise<BedHoldCreationResult> {
    const expiresAt = input.expiresAt ?? new Date(Date.now() + BED_HOLD_TTL_MS);

    if (dbService.isDbConnected()) {
      try {
        return await prisma.$transaction(async (tx) => {
          const hospital = await tx.hospital.findUnique({ where: { id: input.hospitalId } });
          if (!hospital || !hospital.acceptingPatients) {
            throw new Error(`Hospital ${input.hospitalId} is not currently accepting patients`);
          }

          const available =
            input.bedType === 'ICU'
              ? hospital.availableICUBeds
              : hospital.availableEmergencyBeds;
          if (available <= 0) {
            throw new Error(`Hospital ${input.hospitalId} has no available ${input.bedType} beds`);
          }

          const reservation = await tx.bedReservation.create({
            data: {
              incidentId: input.incidentId,
              hospitalId: input.hospitalId,
              bedType: input.bedType,
              status: 'PENDING',
              requestedAt: new Date(),
              expiresAt,
            },
          });

          const holdId = `BHOLD-${Date.now()}-${this.holdIdCounter++}`;
          const hold = await tx.bedHold.create({
            data: {
              id: holdId,
              incidentId: input.incidentId,
              hospitalId: input.hospitalId,
              bedType: input.bedType,
              status: 'PENDING',
              expiresAt,
            },
          });

          const decrement =
            input.bedType === 'ICU' ? { availableICUBeds: { decrement: 1 } } : { availableEmergencyBeds: { decrement: 1 } };
          await tx.hospital.update({
            where: { id: input.hospitalId },
            data: decrement,
          });

          return {
            reservation: this.mapToDomain(reservation),
            hold: this.mapHold(hold, holdId),
          };
        });
      } catch (err: any) {
        console.error('CWHE:', err && err.message);
        if (
          err.message?.includes('not currently accepting') ||
          err.message?.includes('no available')
        ) {
          throw err;
        }
        // Fall through to in-memory path on transient errors
      }
    }

    const hospital = await hospitalRepository.findById(input.hospitalId);
    if (!hospital || !hospital.capacity.acceptingPatients) {
      throw new Error(`Hospital ${input.hospitalId} is not currently accepting patients`);
    }

    const available =
      input.bedType === 'ICU' ? hospital.capacity.availableICUBeds : hospital.capacity.availableEmergencyBeds;
    if (available <= 0) {
      throw new Error(`Hospital ${input.hospitalId} has no available ${input.bedType} beds`);
    }

    const reservation = await this.create({
      incidentId: input.incidentId,
      hospitalId: input.hospitalId,
      bedType: input.bedType,
      status: 'PENDING',
      expiresAt: expiresAt.toISOString(),
    });

    const hold: BedHoldRecord = {
      id: `BHOLD-${Date.now()}-${this.holdIdCounter++}`,
      incidentId: input.incidentId,
      hospitalId: input.hospitalId,
      bedType: input.bedType,
      status: 'PENDING',
      expiresAt,
      createdAt: new Date(),
      reservationId: reservation.id,
    };
    this.bedHoldStore.set(hold.id, hold);

    const decremented =
      input.bedType === 'ICU'
        ? {
            ...hospital.capacity,
            availableICUBeds: Math.max(0, hospital.capacity.availableICUBeds - 1),
          }
        : {
            ...hospital.capacity,
            availableEmergencyBeds: Math.max(0, hospital.capacity.availableEmergencyBeds - 1),
          };

    await hospitalRepository.update(input.hospitalId, { capacity: decremented });

    return { reservation, hold };
  }

  public async findBedHolds(filter: Record<string, unknown> = {}): Promise<BedHoldRecord[]> {
    if (dbService.isDbConnected()) {
      try {
        const records = await prisma.bedHold.findMany({
          where: filter as any,
          orderBy: { createdAt: 'desc' },
        });
        return records.map((r) => this.mapHold(r));
      } catch {
        // Fallback
      }
    }

    let results = Array.from(this.bedHoldStore.values());
    if (filter.incidentId) results = results.filter((h) => h.incidentId === filter.incidentId);
    if (filter.hospitalId) results = results.filter((h) => h.hospitalId === filter.hospitalId);
    if (filter.status) results = results.filter((h) => h.status === filter.status);
    return results;
  }

  public async getBedHold(id: string): Promise<BedHoldRecord | null> {
    if (dbService.isDbConnected()) {
      try {
        const record = await prisma.bedHold.findUnique({ where: { id } });
        if (record) return this.mapHold(record);
      } catch {
        // Fallback
      }
    }
    return this.bedHoldStore.get(id) || null;
  }

  public async findActiveBedHold(
    incidentId: string,
    hospitalId: string,
    bedType: string
  ): Promise<BedHoldRecord | null> {
    const holds = await this.findBedHolds({ incidentId, hospitalId, status: 'PENDING' });
    return holds.find((h) => h.bedType === bedType) || null;
  }

  /**
   * Confirms a PENDING hold without double-decrementing bed availability.
   */
  public async confirmBedHold(holdId: string): Promise<BedHoldRecord> {
    if (dbService.isDbConnected()) {
      try {
        return await prisma.$transaction(async (tx) => {
          const hold = await tx.bedHold.findUnique({ where: { id: holdId } });
          if (!hold) throw new Error(`Bed hold '${holdId}' not found`);
          if (hold.status !== 'PENDING') {
            throw new Error(`Bed hold '${holdId}' is not PENDING (status: ${hold.status})`);
          }
          if (hold.expiresAt < new Date()) {
            throw new Error(`Bed hold '${holdId}' has expired`);
          }

          const updated = await tx.bedHold.update({
            where: { id: holdId },
            data: { status: 'CONFIRMED', confirmedAt: new Date() },
          });

          await tx.bedReservation.updateMany({
            where: { incidentId: hold.incidentId, hospitalId: hold.hospitalId, status: 'PENDING' },
            data: { status: 'CONFIRMED', confirmedAt: new Date() },
          });

          return this.mapHold(updated);
        });
      } catch (err: any) {
        if (err.message?.includes('not PENDING') || err.message?.includes('expired')) throw err;
        // Fall through
      }
    }

    const hold = this.bedHoldStore.get(holdId);
    if (!hold) throw new Error(`Bed hold '${holdId}' not found`);
    if (hold.status !== 'PENDING') {
      throw new Error(`Bed hold '${holdId}' is not PENDING (status: ${hold.status})`);
    }
    if (hold.expiresAt < new Date()) {
      throw new Error(`Bed hold '${holdId}' has expired`);
    }

    hold.status = 'CONFIRMED';
    hold.confirmedAt = new Date();
    if (hold.reservationId) {
      const reservation = this.fallbackStore.get(hold.reservationId);
      if (reservation) {
        reservation.status = 'CONFIRMED';
        reservation.confirmedAt = hold.confirmedAt.toISOString();
      }
    }
    return { ...hold };
  }

  /**
   * Releases a hold (expired/rejected/released) and returns the bed to inventory.
   * Idempotent: terminal holds are returned unchanged.
   */
  public async releaseBedHold(
    holdId: string,
    reason: 'EXPIRED' | 'REJECTED' | 'RELEASED'
  ): Promise<BedHoldRecord> {
    if (dbService.isDbConnected()) {
      try {
        return await prisma.$transaction(async (tx) => {
          const hold = await tx.bedHold.findUnique({ where: { id: holdId } });
          if (!hold) throw new Error(`Bed hold '${holdId}' not found`);
          if (hold.status !== 'PENDING') return this.mapHold(hold);

          const updated = await tx.bedHold.update({
            where: { id: holdId },
            data: { status: reason },
          });

          const increment =
            hold.bedType === 'ICU'
              ? { availableICUBeds: { increment: 1 } }
              : { availableEmergencyBeds: { increment: 1 } };
          await tx.hospital.update({
            where: { id: hold.hospitalId },
            data: increment,
          });

          await tx.bedReservation.updateMany({
            where: {
              incidentId: hold.incidentId,
              hospitalId: hold.hospitalId,
              status: 'PENDING',
            },
            data: { status: reason === 'REJECTED' ? 'REJECTED' : 'EXPIRED' },
          });

          return this.mapHold(updated);
        });
      } catch {
        // Fall through
      }
    }

    const hold = this.bedHoldStore.get(holdId);
    if (!hold) throw new Error(`Bed hold '${holdId}' not found`);
    if (hold.status !== 'PENDING') return { ...hold };

    hold.status = reason;
    if (hold.reservationId) {
      const reservation = this.fallbackStore.get(hold.reservationId);
      if (reservation) {
        reservation.status = reason === 'REJECTED' ? 'REJECTED' : 'EXPIRED';
      }
    }

    const hospital = await hospitalRepository.findById(hold.hospitalId);
    if (hospital) {
      const restored =
        hold.bedType === 'ICU'
          ? {
              ...hospital.capacity,
              availableICUBeds: hospital.capacity.availableICUBeds + 1,
            }
          : {
              ...hospital.capacity,
              availableEmergencyBeds: hospital.capacity.availableEmergencyBeds + 1,
            };
      await hospitalRepository.update(hold.hospitalId, { capacity: restored });
    }

    return { ...hold };
  }

  /**
   * Releases every PENDING hold whose TTL has elapsed, so ICU beds are never
   * leaked by abandoned holds. CONFIRMED holds are intentionally untouched.
   */
  public async sweepExpiredBedHolds(now: Date = new Date()): Promise<BedHoldSweepResult> {
    if (dbService.isDbConnected()) {
      try {
        const expired = await prisma.bedHold.findMany({
          where: { status: 'PENDING', expiresAt: { lt: now } },
          orderBy: { expiresAt: 'asc' },
        });
        const released: BedHoldSweepResult['released'] = [];
        for (const hold of expired) {
          const releasedHold = await this.releaseBedHold(hold.id, 'EXPIRED');
          released.push({
            holdId: releasedHold.id,
            reservationId: releasedHold.reservationId,
            hospitalId: releasedHold.hospitalId,
          });
        }
        return { released, count: released.length };
      } catch {
        // Fall through to in-memory sweep
      }
    }

    const expired = Array.from(this.bedHoldStore.values()).filter(
      (h) => h.status === 'PENDING' && h.expiresAt < now
    );
    const released: BedHoldSweepResult['released'] = [];
    for (const hold of expired) {
      const releasedHold = await this.releaseBedHold(hold.id, 'EXPIRED');
      released.push({
        holdId: releasedHold.id,
        reservationId: releasedHold.reservationId,
        hospitalId: releasedHold.hospitalId,
      });
    }
    return { released, count: released.length };
  }

  public async update(id: string, item: Partial<BedReservation>): Promise<BedReservation | null> {
    const existing = await this.findById(id);
    if (!existing) return null;

    const updated: BedReservation = {
      ...existing,
      ...item,
      confirmedAt: item.status === 'CONFIRMED' ? new Date().toISOString() : existing.confirmedAt,
    };

    if (dbService.isDbConnected()) {
      try {
        const updateData: any = {};
        if (item.status) updateData.status = item.status as PrismaReservationStatus;
        if (item.status === 'CONFIRMED') updateData.confirmedAt = new Date();

        const record = await prisma.bedReservation.update({
          where: { id },
          data: updateData,
        });
        const mapped = this.mapToDomain(record);
        this.fallbackStore.set(id, mapped);
        return mapped;
      } catch (err: any) {
        if (err.code === 'P2003' || err.code === 'P2002' || err.code === 'P2025') {
          throw err;
        }
        // Fallback only if database connection drops
      }
    }

    this.fallbackStore.set(id, updated);
    return updated;
  }

  public async delete(id: string): Promise<boolean> {
    this.fallbackStore.delete(id);
    if (dbService.isDbConnected()) {
      try {
        await prisma.bedReservation.delete({ where: { id } });
      } catch {
        // ignore
      }
    }
    return true;
  }

  private mapHold(record: any, fallbackId?: string): BedHoldRecord {
    return {
      id: record.id ?? fallbackId!,
      incidentId: record.incidentId,
      hospitalId: record.hospitalId,
      bedType: record.bedType,
      status: record.status as BedHoldRecord['status'],
      expiresAt: record.expiresAt instanceof Date ? record.expiresAt : new Date(record.expiresAt),
      confirmedAt: record.confirmedAt
        ? record.confirmedAt instanceof Date
          ? record.confirmedAt
          : new Date(record.confirmedAt)
        : undefined,
      createdAt: record.createdAt instanceof Date ? record.createdAt : new Date(record.createdAt),
      reservationId: record.reservationId ?? undefined,
    };
  }

  private mapToDomain(record: any): BedReservation {
    return {
      id: record.id,
      incidentId: record.incidentId,
      hospitalId: record.hospitalId,
      bedType: record.bedType as any,
      status: record.status,
      requestedAt: record.requestedAt.toISOString(),
      confirmedAt: record.confirmedAt ? record.confirmedAt.toISOString() : undefined,
      expiresAt: record.expiresAt.toISOString(),
    };
  }
}

export const reservationRepository = new ReservationRepository();
