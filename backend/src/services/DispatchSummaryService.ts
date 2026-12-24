import { LocationCoordinates } from '../types';
import { incidentRepository } from '../repositories/IncidentRepository';
import { ambulanceRepository } from '../repositories/AmbulanceRepository';
import { hospitalRepository } from '../repositories/HospitalRepository';
import { reservationRepository } from '../repositories/ReservationRepository';
import { routingService } from './RoutingService';
import { auditService } from './AuditService';
import { webSocketManager } from '../server/websocket';

export interface OutboundAmbulanceAlert {
  id: string;
  incidentId: string;
  ambulanceId: string;
  vehicleNumber: string;
  callsign: string;
  channel: 'SOCKET_IO + AUDIT_LOG';
  message: string;
  sentAt: string;
}

export interface SOSDispatchSummary {
  incidentId: string;
  assignedAmbulance: {
    id: string;
    vehicleNumber: string;
    callsign: string;
    driverName: string;
    driverPhone: string;
    fleetTier: string;
    status: string;
    currentLocation?: LocationCoordinates;
    distanceMeters?: number;
    distanceKm?: number;
    etaMinutes?: number;
  } | null;
  destinationHospital: {
    id: string;
    name: string;
    address: string;
    contactNumber: string;
    location: LocationCoordinates;
    traumaCenterLevel: number;
    availableEmergencyBeds: number;
    availableICUBeds: number;
    distanceMeters?: number;
    distanceKm?: number;
    etaMinutes?: number;
  } | null;
  bedHold: {
    id: string;
    bedType: string;
    status: string;
    expiresAt: string;
  } | null;
  outboundAlert: OutboundAmbulanceAlert | null;
  route: {
    polylineSource: 'OSRM' | 'HAVERSINE_FALLBACK';
    totalDistanceKm: number;
    totalDurationMinutes: number;
    ambulanceToScene: LocationCoordinates[];
    sceneToHospital: LocationCoordinates[];
    polyline: LocationCoordinates[];
    greenCorridor: {
      lookaheadMeters: number;
      junctionCount: number;
      preAlertRequired: boolean;
      corridorClear: boolean;
      trafficCondition: string;
    };
  } | null;
}

export class DispatchSummaryService {
  /**
   * Builds a public-safe, enriched dispatch summary for an SOS incident
   * (ambulance registration/callsign, hospital name/address/distance, 20-min bed hold,
   * outbound alert record, and OSRM/Haversine route polyline).
   * Optionally records and broadcasts the outbound ambulance alert over Socket.IO.
   */
  public async buildSummary(
    incidentId: string,
    options: { recordAlert?: boolean } = {}
  ): Promise<SOSDispatchSummary | null> {
    const incident = await incidentRepository.findById(incidentId);
    if (!incident) return null;

    const sceneLoc = incident.location;
    const ambulance = incident.assignedAmbulanceId
      ? await ambulanceRepository.findById(incident.assignedAmbulanceId)
      : null;
    const hospital = incident.destinationHospitalId
      ? await hospitalRepository.findById(incident.destinationHospitalId)
      : null;

    const holds = await reservationRepository.findBedHolds({ incidentId });
    const latestHold = holds[0] || null;

    let ambToSceneRoute: Awaited<ReturnType<typeof routingService.calculateRouteWithCorridor>> | null = null;
    let sceneToHospRoute: Awaited<ReturnType<typeof routingService.calculateRouteWithCorridor>> | null = null;

    if (ambulance?.currentLocation && sceneLoc) {
      ambToSceneRoute = await routingService.calculateRouteWithCorridor(
        ambulance.currentLocation,
        sceneLoc,
        ambulance.currentLocation
      );
    }

    if (hospital?.location && sceneLoc) {
      sceneToHospRoute = await routingService.calculateRouteWithCorridor(
        sceneLoc,
        hospital.location,
        sceneLoc
      );
    }

    const callsign = ambulance ? `${ambulance.id} · ${ambulance.fleetTier || 'BLS'}` : '';

    const assignedAmbulance = ambulance
      ? {
          id: ambulance.id,
          vehicleNumber: ambulance.vehicleNumber,
          callsign,
          driverName: ambulance.driverName,
          driverPhone: ambulance.driverPhone,
          fleetTier: ambulance.fleetTier || 'BLS',
          status: ambulance.status,
          currentLocation: ambulance.currentLocation,
          distanceMeters: ambToSceneRoute?.distanceMeters,
          distanceKm: ambToSceneRoute?.distanceKm,
          etaMinutes: ambToSceneRoute?.durationMinutes,
        }
      : null;

    const destinationHospital = hospital
      ? {
          id: hospital.id,
          name: hospital.name,
          address: hospital.location.address || `${hospital.location.latitude.toFixed(4)}, ${hospital.location.longitude.toFixed(4)}`,
          contactNumber: hospital.contactNumber,
          location: hospital.location,
          traumaCenterLevel: hospital.capacity.traumaCenterLevel,
          availableEmergencyBeds: hospital.capacity.availableEmergencyBeds,
          availableICUBeds: hospital.capacity.availableICUBeds,
          distanceMeters: sceneToHospRoute?.distanceMeters,
          distanceKm: sceneToHospRoute?.distanceKm,
          etaMinutes: sceneToHospRoute?.durationMinutes,
        }
      : null;

    const bedHold = latestHold
      ? {
          id: latestHold.id,
          bedType: latestHold.bedType,
          status: latestHold.status,
          expiresAt: latestHold.expiresAt.toISOString(),
        }
      : null;

    const ambToScenePoints = ambToSceneRoute?.polyline || [];
    const sceneToHospPoints = sceneToHospRoute?.polyline || [];
    const combinedPolyline =
      ambToScenePoints.length > 0 && sceneToHospPoints.length > 0
        ? [...ambToScenePoints, ...sceneToHospPoints.slice(1)]
        : ambToScenePoints.length > 0
          ? ambToScenePoints
          : sceneToHospPoints;

    const polylineSource: 'OSRM' | 'HAVERSINE_FALLBACK' =
      ambToSceneRoute?.polylineSource === 'OSRM' || sceneToHospRoute?.polylineSource === 'OSRM'
        ? 'OSRM'
        : 'HAVERSINE_FALLBACK';

    const route =
      combinedPolyline.length > 0
        ? {
            polylineSource,
            totalDistanceKm: parseFloat(
              ((ambToSceneRoute?.distanceKm ?? 0) + (sceneToHospRoute?.distanceKm ?? 0)).toFixed(2)
            ),
            totalDurationMinutes:
              (ambToSceneRoute?.durationMinutes ?? 0) + (sceneToHospRoute?.durationMinutes ?? 0),
            ambulanceToScene: ambToScenePoints,
            sceneToHospital: sceneToHospPoints,
            polyline: combinedPolyline,
            greenCorridor: (ambToSceneRoute || sceneToHospRoute)!.greenCorridor,
          }
        : null;

    let outboundAlert: OutboundAmbulanceAlert | null = null;
    if (ambulance) {
      const existingLogs = await auditService.getAuditLogs({
        incidentId,
        action: 'AMBULANCE_DISPATCH_ALERT',
      });

      if (existingLogs.length > 0 && !options.recordAlert) {
        const log = existingLogs[0];
        outboundAlert = {
          id: log.id,
          incidentId,
          ambulanceId: ambulance.id,
          vehicleNumber: ambulance.vehicleNumber,
          callsign,
          channel: 'SOCKET_IO + AUDIT_LOG',
          message: log.what,
          sentAt: log.timestamp,
        };
      } else if (options.recordAlert) {
        const sentAt = new Date().toISOString();
        const message = [
          `108 DISPATCH ALERT -> ${ambulance.vehicleNumber} (${callsign})`,
          `Proceed to ${sceneLoc.address || `${sceneLoc.latitude.toFixed(4)}, ${sceneLoc.longitude.toFixed(4)}`}`,
          ambToSceneRoute ? `(${ambToSceneRoute.distanceKm} km, ETA ~${ambToSceneRoute.durationMinutes} min)` : '',
          hospital ? `| Hospital: ${hospital.name}${latestHold ? ` [20m Bed-Hold ${latestHold.id}]` : ''}` : '',
        ]
          .filter(Boolean)
          .join(' ');

        const auditEntry = await auditService.logEvent({
          who: 'DISPATCH_ALERT_GATEWAY',
          what: message,
          source: 'DISPATCH_CENTER',
          action: 'AMBULANCE_DISPATCH_ALERT',
          result: 'SUCCESS',
          incidentId,
          ambulanceId: ambulance.id,
          hospitalId: hospital?.id,
          metadata: {
            vehicleNumber: ambulance.vehicleNumber,
            callsign,
            channel: 'SOCKET_IO + AUDIT_LOG',
            distanceKm: ambToSceneRoute?.distanceKm,
            etaMinutes: ambToSceneRoute?.durationMinutes,
            bedHoldId: latestHold?.id,
            polylineSource,
          },
        });

        outboundAlert = {
          id: auditEntry.id,
          incidentId,
          ambulanceId: ambulance.id,
          vehicleNumber: ambulance.vehicleNumber,
          callsign,
          channel: 'SOCKET_IO + AUDIT_LOG',
          message,
          sentAt,
        };

        webSocketManager.broadcastAmbulanceAlert({
          alertId: outboundAlert.id,
          incidentId,
          ambulanceId: ambulance.id,
          vehicleNumber: ambulance.vehicleNumber,
          hospitalId: hospital?.id,
          hospitalName: hospital?.name,
          message,
          distanceKm: ambToSceneRoute?.distanceKm,
          etaMinutes: ambToSceneRoute?.durationMinutes,
          sentAt,
        });
      }
    }

    return {
      incidentId,
      assignedAmbulance,
      destinationHospital,
      bedHold,
      outboundAlert,
      route,
    };
  }
}

export const dispatchSummaryService = new DispatchSummaryService();
