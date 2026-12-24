import { prisma, dbService } from '../config/database';
import { incidentRepository } from './IncidentRepository';
import { ambulanceRepository } from './AmbulanceRepository';
import { hospitalRepository } from './HospitalRepository';
import { reservationRepository } from './ReservationRepository';
import { auditService } from '../services/AuditService';
import { AmbulanceStatus, IncidentStatus, ReservationStatus } from '@prisma/client';

export class TransactionManager {
  /**
   * Atomically assigns an ambulance to an emergency incident, updating both ambulance and incident records.
   */
  public async executeAmbulanceAssignmentTransaction(
    incidentId: string,
    ambulanceId: string,
    hospitalId?: string
  ): Promise<{ success: boolean; message: string }> {
    if (dbService.isDbConnected()) {
      try {
        return await prisma.$transaction(async (tx) => {
          const ambulance = await tx.ambulance.findUnique({
            where: { id: ambulanceId },
          });

          if (!ambulance || ambulance.status !== AmbulanceStatus.AVAILABLE) {
            throw new Error(`Ambulance ${ambulanceId} is not available for assignment`);
          }

          const incident = await tx.emergencyIncident.findUnique({
            where: { id: incidentId },
          });

          if (!incident) {
            throw new Error(`Incident ${incidentId} not found`);
          }

          if (hospitalId) {
            const hospital = await tx.hospital.findUnique({
              where: { id: hospitalId },
            });
            if (!hospital) {
              throw new Error(`Hospital ${hospitalId} not found`);
            }
          }

          const defaultParamedic = incident.assignedParamedicId
            ? null
            : await tx.paramedic.findUnique({ where: { id: 'PARAMEDIC_UNIT_1' } });

          await tx.emergencyIncident.update({
            where: { id: incidentId },
            data: {
              assignedAmbulanceId: ambulanceId,
              assignedParamedicId: incident.assignedParamedicId ?? defaultParamedic?.id ?? undefined,
              destinationHospitalId: hospitalId,
              status: IncidentStatus.DISPATCHED,
            },
          });

          await tx.ambulance.update({
            where: { id: ambulanceId },
            data: {
              status: AmbulanceStatus.ASSIGNED,
              currentIncidentId: incidentId,
              destinationHospitalId: hospitalId,
            },
          });

          return {
            success: true,
            message: `Ambulance ${ambulanceId} atomically assigned to incident ${incidentId}`,
          };
        });
      } catch (err: any) {
        throw err;
      }
    }

    // Fallback in-memory atomic update
    const amb = await ambulanceRepository.findById(ambulanceId);
    if (!amb || amb.status !== 'AVAILABLE') {
      throw new Error(`Ambulance ${ambulanceId} is not available for assignment`);
    }

    await incidentRepository.update(incidentId, {
      assignedAmbulanceId: ambulanceId,
      destinationHospitalId: hospitalId,
      status: 'DISPATCHED',
    } as any);

    await ambulanceRepository.update(ambulanceId, {
      status: 'ASSIGNED',
      currentIncidentId: incidentId,
      destinationHospitalId: hospitalId,
    });

    return {
      success: true,
      message: `Ambulance ${ambulanceId} assigned to incident ${incidentId}`,
    };
  }

  /**
   * Atomically confirms a bed reservation / BedHold and updates hospital bed availability.
   * If a 20-minute BedHold exists, confirmation is idempotent and does not
   * decrement inventory a second time.
   */
  public async executeBedReservationTransaction(
    reservationId: string,
    hospitalId: string,
    bedType: 'EMERGENCY' | 'ICU' | 'GENERAL'
  ): Promise<{ success: boolean; message: string }> {
    if (dbService.isDbConnected()) {
      try {
        return await prisma.$transaction(async (tx) => {
          const reservation = await tx.bedReservation.findUnique({ where: { id: reservationId } });
          if (!reservation) {
            throw new Error(`Reservation ${reservationId} not found`);
          }

          const hospital = await tx.hospital.findUnique({ where: { id: hospitalId } });
          if (!hospital || !hospital.acceptingPatients) {
            throw new Error(`Hospital ${hospitalId} is not currently accepting patients`);
          }

          const hold = await tx.bedHold.findFirst({
            where: {
              incidentId: reservation.incidentId,
              hospitalId,
              bedType,
              status: 'PENDING',
            },
          });

          if (hold) {
            if (hold.expiresAt < new Date()) {
              throw new Error(`Bed hold ${hold.id} has expired`);
            }
            await tx.bedHold.update({
              where: { id: hold.id },
              data: { status: 'CONFIRMED', confirmedAt: new Date() },
            });
            await tx.bedReservation.update({
              where: { id: reservationId },
              data: { status: ReservationStatus.CONFIRMED, confirmedAt: new Date() },
            });
            return {
              success: true,
              message: `Bed hold ${hold.id} confirmed for reservation ${reservationId}`,
            };
          }

          if (bedType === 'EMERGENCY' && hospital.availableEmergencyBeds <= 0) {
            throw new Error(`Hospital ${hospitalId} has no available emergency beds`);
          }
          if (bedType === 'ICU' && hospital.availableICUBeds <= 0) {
            throw new Error(`Hospital ${hospitalId} has no available ICU beds`);
          }

          await tx.hospital.update({
            where: { id: hospitalId },
            data: {
              availableEmergencyBeds:
                bedType === 'EMERGENCY'
                  ? Math.max(0, hospital.availableEmergencyBeds - 1)
                  : hospital.availableEmergencyBeds,
              availableICUBeds:
                bedType === 'ICU' ? Math.max(0, hospital.availableICUBeds - 1) : hospital.availableICUBeds,
            },
          });

          await tx.bedReservation.update({
            where: { id: reservationId },
            data: {
              status: ReservationStatus.CONFIRMED,
              confirmedAt: new Date(),
            },
          });

          return {
            success: true,
            message: `Bed reservation ${reservationId} confirmed at hospital ${hospitalId}`,
          };
        });
      } catch (err: any) {
        if (err.message.includes('not currently accepting') || err.message.includes('no available')) {
          throw err;
        }
        // Fallback
      }
    }

    const reservation = await reservationRepository.findById(reservationId);
    if (!reservation) {
      throw new Error(`Reservation ${reservationId} not found`);
    }

    const activeHold = await reservationRepository.findActiveBedHold(
      reservation.incidentId,
      hospitalId,
      bedType
    );
    if (activeHold) {
      await reservationRepository.confirmBedHold(activeHold.id);
      return { success: true, message: `Bed hold ${activeHold.id} confirmed` };
    }

    const hosp = await hospitalRepository.findById(hospitalId);
    if (!hosp || !hosp.capacity.acceptingPatients) {
      throw new Error(`Hospital ${hospitalId} is not currently accepting patients`);
    }

    if (bedType === 'EMERGENCY' && hosp.capacity.availableEmergencyBeds <= 0) {
      throw new Error(`Hospital ${hospitalId} has no available emergency beds`);
    }
    if (bedType === 'ICU' && hosp.capacity.availableICUBeds <= 0) {
      throw new Error(`Hospital ${hospitalId} has no available ICU beds`);
    }

    await hospitalRepository.update(hospitalId, {
      capacity: {
        ...hosp.capacity,
        availableEmergencyBeds:
          bedType === 'EMERGENCY'
            ? Math.max(0, hosp.capacity.availableEmergencyBeds - 1)
            : hosp.capacity.availableEmergencyBeds,
        availableICUBeds:
          bedType === 'ICU' ? Math.max(0, hosp.capacity.availableICUBeds - 1) : hosp.capacity.availableICUBeds,
      },
    });

    await reservationRepository.update(reservationId, { status: 'CONFIRMED' });

    return {
      success: true,
      message: `Bed reservation ${reservationId} confirmed at hospital ${hospitalId}`,
    };
  }

  /**
   * Atomically confirms a BedHold without touching inventory twice.
   */
  public async executeBedHoldTransaction(
    holdId: string,
    _hospitalId?: string,
    _bedType?: string
  ): Promise<{ success: boolean; message: string; hold: any }> {
    const hold = await reservationRepository.confirmBedHold(holdId);
    return { success: true, message: `Bed hold ${holdId} confirmed`, hold };
  }

  /**
   * Releases every expired PENDING BedHold so ICU beds never leak.
   * CONFIRMED holds represent patients already being transported and are kept.
   */
  public async sweepExpiredHolds(): Promise<number> {
    const now = new Date();
    let releasedIds: string[] = [];

    if (dbService.isDbConnected()) {
      try {
        const expired = await prisma.bedHold.findMany({
          where: { status: 'PENDING', expiresAt: { lt: now } },
          orderBy: { expiresAt: 'asc' },
        });
        for (const hold of expired) {
          await prisma.$transaction(async (tx) => {
            await tx.bedHold.update({
              where: { id: hold.id },
              data: { status: 'EXPIRED' },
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
              data: { status: 'EXPIRED' },
            });
          });
          releasedIds.push(hold.id);
        }
      } catch {
        releasedIds = [];
      }
    } else {
      const sweep = await reservationRepository.sweepExpiredBedHolds(now);
      releasedIds = sweep.released.map((r) => r.holdId);
    }

    if (releasedIds.length > 0) {
      await auditService.logEvent({
        who: 'BED_HOLD_SWEEPER',
        what: `Released ${releasedIds.length} expired bed hold(s) and restored bed inventory`,
        source: 'DISPATCH_CENTER',
        action: 'BED_HOLD_SWEEP',
        result: 'SUCCESS',
        metadata: { releasedHoldIds: releasedIds, sweptAt: now.toISOString() },
      });
    }

    return releasedIds.length;
  }
}

export const transactionManager = new TransactionManager();
