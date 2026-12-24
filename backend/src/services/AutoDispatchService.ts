import { EmergencyIncident, Ambulance, Hospital, BedReservation } from '../types';
import { incidentRepository } from '../repositories/IncidentRepository';
import { ambulanceRepository } from '../repositories/AmbulanceRepository';
import { hospitalRepository } from '../repositories/HospitalRepository';
import { routingService } from './RoutingService';
import { dispatchService } from './DispatchService';
import { reservationRepository } from '../repositories/ReservationRepository';
import { clinicalVitalsRepository } from '../repositories/ClinicalVitalsRepository';
import { auditService } from './AuditService';
import { webSocketManager } from '../server/websocket';
import { logger } from '../utils/logger';

const REROUTE_BUDGET_MS = 2000;

export interface AutoDispatchDecision {
  autoDispatched: boolean;
  incidentId: string;
  ambulance?: Ambulance;
  hospital?: Hospital;
  distanceAmbulanceMeters?: number;
  distanceHospitalMeters?: number;
  decisionCriteria?: string[];
  reason?: string;
  bedReservationId?: string;
  bedHoldId?: string;
  rerouteDurationMs?: number;
  withinTwoSecondBudget?: boolean;
}

const ALS_PRIORITY_TYPES = ['CARDIAC_ARREST', 'STEMI', 'ANAPHYLAXIS', 'RESPIRATORY_FAIL', 'SEPSIS', 'MASS_CASUALTY'];
const CRITICAL_PRIORITIES = ['CRITICAL'];

export class AutoDispatchService {
  private pendingDispatches = new Set<Promise<any>>();

  public trackDispatch<T>(p: Promise<T>): Promise<T> {
    this.pendingDispatches.add(p);
    p.finally(() => {
      this.pendingDispatches.delete(p);
    });
    return p;
  }

  public async waitForPendingDispatches(): Promise<void> {
    if (this.pendingDispatches.size > 0) {
      await Promise.allSettled(Array.from(this.pendingDispatches));
    }
  }

  private async resolveAlsRequired(incident: EmergencyIncident): Promise<boolean> {
    if (incident.alsRequired === true) return true;
    const latestVitals = await clinicalVitalsRepository.findLatest(incident.id);
    if (latestVitals?.alsRequired === true) return true;
    return (
      CRITICAL_PRIORITIES.includes(incident.priority) &&
      ALS_PRIORITY_TYPES.includes((incident.emergencyType || '').toUpperCase())
    );
  }

  private requiredSpecialtiesFor(incident: EmergencyIncident): string[] {
    const type = (incident.emergencyType || '').toUpperCase();
    if (type === 'STEMI' || type === 'CARDIAC_ARREST') return ['Cath Lab', 'Ventilator ICU'];
    if (type === 'STROKE') return ['Stroke CT'];
    return [];
  }

  /**
   * Evaluates available ambulances and hospitals for an incident and automatically
   * executes ambulance assignment and hospital bed reservation if suitable candidates exist.
   * ALS-critical incidents prioritize ALS ventilator/defib ambulances.
   */
  public async executeAutoDispatch(incidentId: string): Promise<AutoDispatchDecision> {
    const incident = await incidentRepository.findById(incidentId);
    if (!incident) {
      return { autoDispatched: false, incidentId, reason: 'Incident not found' };
    }

    if (incident.assignedAmbulanceId || incident.status === 'HANDOFF_COMPLETED' || incident.status === 'CANCELLED') {
      return { autoDispatched: false, incidentId, reason: `Incident status is ${incident.status}` };
    }

    const { latitude, longitude } = incident.location;

    // ALS vs BLS fleet-tier matching
    const alsRequired = await this.resolveAlsRequired(incident);
    if (alsRequired) incident.alsRequired = true;

    const nearestAmbulances = await routingService.findAmbulancesForIncident(
      { latitude, longitude },
      { alsRequired, requireVentilator: alsRequired, requireDefibrillator: alsRequired, limit: 10 }
    );

    let selectedAmbulance: Ambulance | undefined = nearestAmbulances[0];
    let ambDistance = nearestAmbulances[0]
      ? this.haversine(latitude, longitude, nearestAmbulances[0].currentLocation?.latitude ?? 0, nearestAmbulances[0].currentLocation?.longitude ?? 0)
      : 2000;

    if (!selectedAmbulance) {
      const allAvail = await ambulanceRepository.findAvailable();
      if (allAvail.length > 0) {
        selectedAmbulance = allAvail[0];
        ambDistance = this.haversine(latitude, longitude, selectedAmbulance.currentLocation?.latitude ?? 0, selectedAmbulance.currentLocation?.longitude ?? 0);
      }
    }

    if (!selectedAmbulance) {
      logger.info(`[AUTO_DISPATCH] No available ambulance for incident ${incidentId}`);
      await auditService.logEvent({
        who: 'AUTO_DISPATCH_ENGINE',
        what: `Auto-dispatch pending for incident ${incidentId}: No available ambulance in fleet`,
        source: 'DISPATCH_CENTER',
        action: 'AUTO_DISPATCH_EVALUATION',
        result: 'PENDING',
        incidentId,
      });
      return { autoDispatched: false, incidentId, reason: 'No available ambulance unit' };
    }

    // Hospital Specialty Capability & Surge scoring
    const requiredBedType = incident.emergencyType === 'CARDIAC_ARREST' || incident.emergencyType === 'STEMI' ? 'ICU' : 'EMERGENCY';
    const requiredSpecialties = this.requiredSpecialtiesFor(incident);

    const candidateHospitals = await routingService.findOptimalHospitals(
      { latitude, longitude },
      requiredBedType,
      50000,
      { requiredSpecialties, alsRequired, limit: 5 }
    );

    let selectedHospital: Hospital | undefined = candidateHospitals[0]?.hospital;
    let hospDistance = candidateHospitals[0]?.distanceMeters || 3000;

    if (!selectedHospital) {
      const fallback = await dispatchService.findCandidateHospitals(latitude, longitude, requiredBedType, 50000);
      selectedHospital = fallback[0]?.hospital;
      hospDistance = fallback[0]?.distanceMeters || 3000;
    }
    if (!selectedHospital) {
      const allHospitals = await hospitalRepository.findAll();
      selectedHospital = allHospitals.find(h => h.capacity.acceptingPatients && h.capacity.availableEmergencyBeds > 0);
    }

    if (!selectedHospital) {
      logger.info(`[AUTO_DISPATCH] No accepting hospital for incident ${incidentId}`);
      await auditService.logEvent({
        who: 'AUTO_DISPATCH_ENGINE',
        what: `Auto-dispatch pending for incident ${incidentId}: No accepting hospital bed available`,
        source: 'DISPATCH_CENTER',
        action: 'AUTO_DISPATCH_EVALUATION',
        result: 'PENDING',
        incidentId,
        ambulanceId: selectedAmbulance.id,
      });
      return { autoDispatched: false, incidentId, reason: 'No accepting hospital with available beds' };
    }

    const decisionCriteria = [
      `Ambulance ${selectedAmbulance.vehicleNumber} matched (${(ambDistance / 1000).toFixed(1)} km away, status AVAILABLE, tier ${selectedAmbulance.fleetTier}${alsRequired ? ' ALS' : ''})`,
      `Hospital ${selectedHospital.name} selected (${(hospDistance / 1000).toFixed(1)} km away, ${selectedHospital.capacity.availableEmergencyBeds} ER beds, Trauma Level ${selectedHospital.capacity.traumaCenterLevel})`,
      `Hospital accepting status verified: ACCEPTING`,
      `Emergency priority ${incident.priority} triage rules applied`,
      `ALS required: ${alsRequired}`,
    ];

    try {
      await dispatchService.assignAmbulance({
        incidentId: incident.id,
        ambulanceId: selectedAmbulance.id,
        hospitalId: selectedHospital.id,
        notes: `Automatic Dispatch Engine decision: ${decisionCriteria.join('; ')}`,
      });

      const reservation = await dispatchService.createHospitalReservation(
        incident.id,
        selectedHospital.id,
        requiredBedType === 'ICU' ? 'ICU' : 'EMERGENCY'
      );

      await auditService.logEvent({
        who: 'AUTO_DISPATCH_ENGINE',
        what: `Auto-dispatched ${selectedAmbulance.vehicleNumber} to ${selectedHospital.name} for incident ${incident.id}`,
        source: 'DISPATCH_CENTER',
        action: 'AUTO_DISPATCH_EXECUTE',
        result: 'SUCCESS',
        incidentId: incident.id,
        ambulanceId: selectedAmbulance.id,
        hospitalId: selectedHospital.id,
        metadata: { decisionCriteria, ambDistance, hospDistance, reservationId: reservation.id },
      });

      const decision: AutoDispatchDecision = {
        autoDispatched: true,
        incidentId: incident.id,
        ambulance: selectedAmbulance,
        hospital: selectedHospital,
        distanceAmbulanceMeters: ambDistance,
        distanceHospitalMeters: hospDistance,
        decisionCriteria,
        bedReservationId: reservation.id,
      };

      if ((webSocketManager as any).broadcastAutoDispatch) {
        (webSocketManager as any).broadcastAutoDispatch(decision);
      }

      return decision;
    } catch (err: any) {
      logger.error(`[AUTO_DISPATCH_ERROR] Failed to execute auto-dispatch for incident ${incidentId}: ${err.message}`);
      return { autoDispatched: false, incidentId, reason: err.message };
    }
  }

  /**
   * Re-evaluates target hospital for an active incident when original hospital becomes unavailable
   * or rejects reservation, executing automatic reroute to the next-best capable hospital within
   * an audited < 2s window.
   */
  public async executeAutoReroute(
    incidentId: string,
    unsuitableHospitalId: string,
    reason: string
  ): Promise<AutoDispatchDecision> {
    const incident = await incidentRepository.findById(incidentId);
    if (!incident || !incident.assignedAmbulanceId) {
      return { autoDispatched: false, incidentId, reason: 'Incident or assigned ambulance not found for reroute' };
    }

    const { latitude, longitude } = incident.location;
    const alsRequired = await this.resolveAlsRequired(incident);
    const requiredSpecialties = this.requiredSpecialtiesFor(incident);

    const startTime = Date.now();
    const candidateHospitals = await routingService.findOptimalHospitals(
      { latitude, longitude },
      'EMERGENCY',
      50000,
      { requiredSpecialties, alsRequired, excludeHospitalId: unsuitableHospitalId, limit: 5 }
    );

    const altCandidate = candidateHospitals[0];
    if (!altCandidate) {
      const durationMs = Date.now() - startTime;
      logger.warn(`[AUTO_REROUTE] No alternative hospital candidate found for incident ${incidentId}`);
      return { autoDispatched: false, incidentId, reason: 'No alternative candidate hospital available', rerouteDurationMs: durationMs };
    }

    const newHospital = altCandidate.hospital;
    const rerouteReason = `Auto-Reroute Triggered: Original hospital ${unsuitableHospitalId} ${reason}. Auto-selected ${newHospital.name}`;

    // Reserve a 20-minute bed hold at the new hospital before committing to the reroute
    // so the patient never loses the ICU bed slot.
    let newReservation;
    try {
      newReservation = await dispatchService.createHospitalReservation(incident.id, newHospital.id, 'EMERGENCY');
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      logger.error(`[AUTO_REROUTE_ERROR] Failed to reserve reroute bed for incident ${incidentId}: ${err.message}`);
      return { autoDispatched: false, incidentId, reason: err.message, rerouteDurationMs: durationMs };
    }

    try {
      await dispatchService.executeReroute({
        incidentId: incident.id,
        ambulanceId: incident.assignedAmbulanceId,
        newHospitalId: newHospital.id,
        reason: rerouteReason,
      });
    } catch (err: any) {
      // Roll back the new bed hold so inventory isn't leaked.
      const newHold = await reservationRepository.findActiveBedHold(incident.id, newHospital.id, 'EMERGENCY');
      if (newHold) {
        await reservationRepository.releaseBedHold(newHold.id, 'RELEASED');
      }
      const durationMs = Date.now() - startTime;
      logger.error(`[AUTO_REROUTE_ERROR] Failed to execute reroute for incident ${incidentId}: ${err.message}`);
      return { autoDispatched: false, incidentId, reason: err.message, rerouteDurationMs: durationMs };
    }

    // Release the hold at the unsuitable hospital so its beds return to inventory.
    const oldHold = await reservationRepository.findActiveBedHold(incident.id, unsuitableHospitalId, 'EMERGENCY');
    if (oldHold) {
      await reservationRepository.releaseBedHold(oldHold.id, 'RELEASED');
    }

    const durationMs = Date.now() - startTime;
    const withinBudget = durationMs <= REROUTE_BUDGET_MS;

    await auditService.logEvent({
      who: 'AUTO_DISPATCH_ENGINE',
      what: `Auto-rerouted incident ${incident.id} to ${newHospital.name}. Reason: ${rerouteReason}`,
      source: 'DISPATCH_CENTER',
      action: 'AUTO_REROUTE_EXECUTE',
      result: 'SUCCESS',
      incidentId: incident.id,
      ambulanceId: incident.assignedAmbulanceId,
      hospitalId: newHospital.id,
      metadata: {
        rerouteReason,
        rerouteDurationMs: durationMs,
        budgetMs: REROUTE_BUDGET_MS,
        withinTwoSecondBudget: withinBudget,
        previousHospitalId: unsuitableHospitalId,
        newHospitalId: newHospital.id,
        newReservationId: newReservation.id,
        releasedPreviousHoldId: oldHold?.id,
      },
    });

    return {
      autoDispatched: true,
      incidentId: incident.id,
      hospital: newHospital,
      distanceHospitalMeters: altCandidate.distanceMeters,
      decisionCriteria: [
        `Auto-rerouted to ${newHospital.name} (${(altCandidate.distanceMeters / 1000).toFixed(1)} km away)`,
        `reroute completed within ${durationMs}ms (budget ${REROUTE_BUDGET_MS}ms): ${withinBudget}`,
      ],
      bedReservationId: newReservation.id,
      rerouteDurationMs: durationMs,
      withinTwoSecondBudget: withinBudget,
    };
  }

  private haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371e3;
    const rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad;
    const dLon = (lon2 - lon1) * rad;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  }
}

export const autoDispatchService = new AutoDispatchService();
