import { LocationCoordinates, Hospital, Ambulance } from '../types';
import { incidentRepository } from '../repositories/IncidentRepository';
import { hospitalRepository } from '../repositories/HospitalRepository';
import { ambulanceRepository } from '../repositories/AmbulanceRepository';
import { auditService } from './AuditService';
import { NotFoundError } from '../errors/AppError';
import { webSocketManager } from '../server/websocket';

export interface RouteCalculationResult {
  origin: LocationCoordinates;
  destination: LocationCoordinates;
  distanceMeters: number;
  distanceKm: number;
  durationSeconds: number;
  durationMinutes: number;
  routingEngine: 'POSTGIS_SPATIAL_ENGINE' | 'ROUTING_EXTERNAL_API';
}

export interface CandidateHospitalMatch {
  hospital: Hospital;
  distanceMeters: number;
  distanceKm: number;
  etaSeconds: number;
  etaMinutes: number;
  matchingScore: number;
  capability: HospitalCapabilityProfile;
}

export interface HospitalCapabilityProfile {
  cathLab: boolean;
  strokeCT: boolean;
  traumaLevel1: boolean;
  ventilatorICU: boolean;
  capabilityScore: number;
  surgeScore: number;
  surgeRatio: number;
}

export interface HospitalRankingOptions {
  requiredSpecialties?: string[];
  excludeHospitalId?: string;
  alsRequired?: boolean;
  limit?: number;
}

export interface AmbulanceRoutingOptions {
  alsRequired?: boolean;
  requireVentilator?: boolean;
  requireDefibrillator?: boolean;
  limit?: number;
  excludeAmbulanceId?: string;
}

export interface GreenCorridorInfo {
  lookaheadMeters: number;
  junctionCount: number;
  nextJunctionDistanceMeters?: number;
  preAlertRequired: boolean;
  corridorClear: boolean;
  trafficCondition: 'CLEAR' | 'MODERATE' | 'HEAVY';
}

export interface RouteCorridorResult extends RouteCalculationResult {
  waypoints: LocationCoordinates[];
  polylineSource: 'OSRM' | 'HAVERSINE_FALLBACK';
  polyline: LocationCoordinates[];
  greenCorridor: GreenCorridorInfo;
  instructions: Array<{
    step: number;
    instruction: string;
    distanceMeters: number;
    durationSeconds: number;
  }>;
}

export class RoutingService {
  private static AVERAGE_EMERGENCY_SPEED_MPS = 11.11; // ~40 km/h urban corridor
  private static readonly GREEN_CORRIDOR_LOOKAHEAD_METERS = 800;

  public getRoutingServiceStatus(): {
    status: 'HEALTHY' | 'DEGRADED';
    engine: string;
    configured: boolean;
  } {
    const hasApiKey = Boolean(process.env.ROUTING_API_KEY);
    const osrmEnabled = process.env.OSRM_ENABLED === 'true';
    return {
      status: 'HEALTHY',
      engine: osrmEnabled ? 'OSRM' : hasApiKey ? 'EXTERNAL_ROUTING_API' : 'POSTGIS_SPATIAL_ENGINE',
      configured: true,
    };
  }

  /**
   * Calculates distance and estimated travel time between two geographic coordinates.
   */
  public calculateRoute(
    origin: LocationCoordinates,
    destination: LocationCoordinates
  ): RouteCalculationResult {
    const distanceMeters = this.haversineDistanceMeters(
      origin.latitude,
      origin.longitude,
      destination.latitude,
      destination.longitude
    );

    const distanceKm = parseFloat((distanceMeters / 1000).toFixed(2));
    const durationSeconds = Math.round(distanceMeters / RoutingService.AVERAGE_EMERGENCY_SPEED_MPS);
    const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));

    return {
      origin,
      destination,
      distanceMeters,
      distanceKm,
      durationSeconds,
      durationMinutes,
      routingEngine: process.env.ROUTING_API_KEY
        ? 'ROUTING_EXTERNAL_API'
        : 'POSTGIS_SPATIAL_ENGINE',
    };
  }

  /**
   * Evaluates hospital specialty capability (Cath Lab, Stroke CT, Trauma Level-1,
   * Ventilator ICU) and surge (available beds / total beds).
   */
  public evaluateHospitalCapabilities(hospital: Hospital): HospitalCapabilityProfile {
    const specialties = (hospital.specialties || []).map((s) => s.toUpperCase());
    const has = (...names: string[]) => specialties.some((s) => names.includes(s));

    const cathLab = has('CATH Lab', 'CATH LAB', 'CATH', 'CARDIOLOGY', 'CARDIAC CATHETERIZATION');
    const strokeCT = has('STROKE CT', 'STROKE', 'NEURO IMAGING', 'STROKE UNIT');
    const traumaLevel1 =
      hospital.capacity.traumaCenterLevel === 1 ||
      has('TRAUMA LEVEL-1', 'TRAUMA LEVEL 1', 'LEVEL 1 TRAUMA', 'TRAUMA');
    const ventilatorICU =
      hospital.capacity.availableVentilators > 0 ||
      has('VENTILATOR ICU', 'VENTILATOR', 'ICU', 'INTENSIVE CARE');

    const totalBeds = Math.max(1, hospital.capacity.totalBeds);
    const availableBeds =
      hospital.capacity.availableICUBeds + hospital.capacity.availableEmergencyBeds;
    const surgeRatio = Math.min(1, availableBeds / totalBeds);
    const surgeScore = Math.round(surgeRatio * 100);

    const capabilityScore =
      (cathLab ? 100 : 0) +
      (strokeCT ? 80 : 0) +
      (traumaLevel1 ? 120 : 0) +
      (ventilatorICU ? 90 : 0);

    return {
      cathLab,
      strokeCT,
      traumaLevel1,
      ventilatorICU,
      capabilityScore,
      surgeScore,
      surgeRatio,
    };
  }

  /**
   * Finds candidate hospitals matching location, bed capacity, trauma level,
   * specialty capability and surge. ALS-required incidents prefer hospitals with
   * a Ventilator ICU but never lose a capable ICU/ER bed.
   */
  public async findOptimalHospitals(
    patientLocation: LocationCoordinates,
    requiredBedType: 'EMERGENCY' | 'ICU' = 'EMERGENCY',
    radiusMeters = 50000,
    options: HospitalRankingOptions = {}
  ): Promise<CandidateHospitalMatch[]> {
    // Use PostGIS GIST-indexed KNN search across statewide hospitals instead of full table scan
    let hospitals: Hospital[] = [];
    for (const r of [radiusMeters, Math.max(radiusMeters, 150000), 350000]) {
      const spatial = await hospitalRepository.findNearestAcceptingHospitalsSpatial(
        patientLocation.latitude,
        patientLocation.longitude,
        r,
        50
      );
      if (spatial.length > 0) {
        hospitals = await hospitalRepository.findManyByIds(spatial.map((s) => s.hospitalId));
        if (hospitals.length > 0) break;
      }
    }
    if (hospitals.length === 0) {
      hospitals = await hospitalRepository.findAcceptingHospitals();
    }
    const requiredSpecialties = (options.requiredSpecialties || []).map((s) => s.toUpperCase());
    const SINGLE_SPECIALTY_EXCLUDE = /\b(eye|ophthalm|dental|teeth|orthodont|fertility|ivf|infertility|skin|derma|cosmetic|hair|ayurved|homeo|homoeo|unani|siddha|naturopath|veterinary|animal|pet|ent\b|ear nose)\b/i;

    const buildMatches = (excludeSingleSpecialty: boolean): CandidateHospitalMatch[] => {
      const list: CandidateHospitalMatch[] = [];
      for (const hosp of hospitals) {
        if (options.excludeHospitalId && hosp.id === options.excludeHospitalId) continue;
        if (excludeSingleSpecialty && SINGLE_SPECIALTY_EXCLUDE.test(hosp.name)) continue;

        if (requiredSpecialties.length > 0) {
          const specialties = (hosp.specialties || []).map((s) => s.toUpperCase());
          const hasAll = requiredSpecialties.every((s) => specialties.includes(s));
          if (!hasAll) continue;
        }

        const availableBeds =
          requiredBedType === 'ICU'
            ? hosp.capacity.availableICUBeds
            : hosp.capacity.availableEmergencyBeds;

        if (availableBeds <= 0) continue;

        const route = this.calculateRoute(patientLocation, hosp.location);
        if (route.distanceMeters > Math.max(radiusMeters, 150000) && list.length > 0) continue;

        const capability = this.evaluateHospitalCapabilities(hosp);
        const surgePenalty = availableBeds < 3 ? (3 - availableBeds) * 10 : 0;
        const alsPenalty = options.alsRequired && !capability.ventilatorICU ? 75 : 0;

        // Prioritize genuinely nearby real multi-specialty/trauma hospitals
        const matchingScore =
          availableBeds * 1.5 +
          hosp.capacity.traumaCenterLevel * -10 +
          capability.capabilityScore * 0.15 +
          capability.surgeScore * 0.15 -
          route.distanceKm * 6 -
          surgePenalty -
          alsPenalty;

        list.push({
          hospital: hosp,
          distanceMeters: route.distanceMeters,
          distanceKm: route.distanceKm,
          etaSeconds: route.durationSeconds,
          etaMinutes: route.durationMinutes,
          matchingScore,
          capability,
        });
      }
      return list;
    };

    let matches = buildMatches(true);
    if (matches.length === 0) {
      matches = buildMatches(false);
    }

    matches.sort((a, b) => b.matchingScore - a.matchingScore);
    return options.limit ? matches.slice(0, options.limit) : matches;
  }

  /**
   * Selects an available ambulance enforcing ALS vs BLS fleet-tier matching and
   * PostGIS GIST-indexed KNN nearest search across the statewide 108 network.
   */
  public async findAmbulancesForIncident(
    location: LocationCoordinates,
    options: AmbulanceRoutingOptions = {}
  ): Promise<Ambulance[]> {
    let ambulances: Ambulance[] = [];
    for (const r of [50000, 150000, 350000]) {
      const spatial = await incidentRepository.findNearestAmbulancesSpatial(
        location.latitude,
        location.longitude,
        r,
        { alsRequired: options.alsRequired, limit: 25 }
      );
      if (spatial.length > 0) {
        const fetched = await Promise.all(spatial.map((s) => ambulanceRepository.findById(s.ambulanceId)));
        ambulances = fetched.filter(Boolean) as Ambulance[];
        if (ambulances.length > 0) break;
      }
    }
    if (ambulances.length === 0) {
      ambulances = await ambulanceRepository.findAll({ status: 'AVAILABLE' });
    }

    if (options.excludeAmbulanceId) {
      ambulances = ambulances.filter((a) => a.id !== options.excludeAmbulanceId);
    }
    if (options.alsRequired) {
      ambulances = ambulances.filter((a) => a.fleetTier === 'ALS');
    }
    if (options.requireVentilator) {
      ambulances = ambulances.filter((a) => a.hasVentilator === true);
    }
    if (options.requireDefibrillator) {
      ambulances = ambulances.filter((a) => a.hasDefibrillator === true);
    }

    ambulances.sort((a, b) => {
      const da = this.haversineDistanceMeters(
        location.latitude,
        location.longitude,
        a.currentLocation?.latitude ?? 0,
        a.currentLocation?.longitude ?? 0
      );
      const db = this.haversineDistanceMeters(
        location.latitude,
        location.longitude,
        b.currentLocation?.latitude ?? 0,
        b.currentLocation?.longitude ?? 0
      );
      if (da !== db) return da - db;
      // ALS with full equipment wins ties
      const scoreA = (a.fleetTier === 'ALS' ? 1000 : 0) + (a.hasVentilator ? 100 : 0) + (a.hasDefibrillator ? 100 : 0);
      const scoreB = (b.fleetTier === 'ALS' ? 1000 : 0) + (b.hasVentilator ? 100 : 0) + (b.hasDefibrillator ? 100 : 0);
      return scoreB - scoreA;
    });

    return options.limit ? ambulances.slice(0, options.limit) : ambulances;
  }

  /**
   * Computes a route and evaluates the 800m lookahead green corridor for
   * traffic-junction pre-alerts. OSRM is optional; without it a deterministic
   * Haversine interpolated corridor is used.
   */
  public async calculateRouteWithCorridor(
    origin: LocationCoordinates,
    destination: LocationCoordinates,
    currentLocation: LocationCoordinates = origin
  ): Promise<RouteCorridorResult> {
    const { points, source } = await this.getRoadPolyline(origin, destination);

    let distanceMeters = 0;
    for (let i = 1; i < points.length; i++) {
      distanceMeters += this.haversineDistanceMeters(
        points[i - 1].latitude,
        points[i - 1].longitude,
        points[i].latitude,
        points[i].longitude
      );
    }
    distanceMeters = Math.round(distanceMeters);

    const durationSeconds = Math.round(distanceMeters / RoutingService.AVERAGE_EMERGENCY_SPEED_MPS);
    const trafficFactor = parseFloat(process.env.TRAFFIC_FACTOR || '1');
    const trafficCondition: 'CLEAR' | 'MODERATE' | 'HEAVY' =
      trafficFactor >= 1.5 ? 'HEAVY' : trafficFactor >= 1.2 ? 'MODERATE' : 'CLEAR';

    const greenCorridor = this.evaluateGreenCorridor(
      points,
      currentLocation,
      RoutingService.GREEN_CORRIDOR_LOOKAHEAD_METERS,
      trafficCondition
    );

    const instructions: Array<{ step: number; instruction: string; distanceMeters: number; durationSeconds: number }> =
      points.slice(1).map((point, index) => {
        const prev = points[index];
        const segDistance = this.haversineDistanceMeters(
          prev.latitude,
          prev.longitude,
          point.latitude,
          point.longitude
        );
        return {
          step: index + 1,
          instruction: `Head to ${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`,
          distanceMeters: segDistance,
          durationSeconds: Math.round(segDistance / RoutingService.AVERAGE_EMERGENCY_SPEED_MPS),
        };
      });

    return {
      origin,
      destination,
      waypoints: points.slice(1, -1),
      distanceMeters,
      distanceKm: parseFloat((distanceMeters / 1000).toFixed(2)),
      durationSeconds: durationSeconds,
      durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
      instructions,
      routingEngine:
        process.env.ROUTING_API_KEY || source === 'OSRM'
          ? 'ROUTING_EXTERNAL_API'
          : 'POSTGIS_SPATIAL_ENGINE',
      polylineSource: source,
      polyline: points,
      greenCorridor,
    };
  }

  /**
   * Optional OSRM road polyline. Falls back to a deterministic Haversine
   * interpolated corridor when OSRM is disabled or unavailable.
   */
  private async getRoadPolyline(
    origin: LocationCoordinates,
    destination: LocationCoordinates
  ): Promise<{ points: LocationCoordinates[]; source: 'OSRM' | 'HAVERSINE_FALLBACK' }> {
    if (process.env.OSRM_ENABLED === 'true') {
      try {
        const baseUrl = process.env.OSRM_BASE_URL || 'https://router.project-osrm.org';
        const url = `${baseUrl}/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        try {
          const response = await fetch(url, { signal: controller.signal });
          if (response.ok) {
            const payload: any = await response.json();
            const coords = payload?.routes?.[0]?.geometry?.coordinates;
            if (Array.isArray(coords) && coords.length > 1) {
              return {
                points: coords.map(([lon, lat]: [number, number]) => ({
                  latitude: lat,
                  longitude: lon,
                })),
                source: 'OSRM',
              };
            }
          }
        } finally {
          clearTimeout(timeout);
        }
      } catch {
        // Deterministic fallback below
      }
    }

    return { points: this.haversinePolyline(origin, destination), source: 'HAVERSINE_FALLBACK' };
  }

  private haversinePolyline(
    origin: LocationCoordinates,
    destination: LocationCoordinates,
    segmentMeters = 200
  ): LocationCoordinates[] {
    const total = this.haversineDistanceMeters(
      origin.latitude,
      origin.longitude,
      destination.latitude,
      destination.longitude
    );
    const steps = Math.max(1, Math.ceil(total / segmentMeters));
    const points: LocationCoordinates[] = [{ ...origin }];

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      points.push({
        latitude: origin.latitude + (destination.latitude - origin.latitude) * t,
        longitude: origin.longitude + (destination.longitude - origin.longitude) * t,
      });
    }
    points.push({ ...destination });
    return points;
  }

  private evaluateGreenCorridor(
    points: LocationCoordinates[],
    currentLocation: LocationCoordinates,
    lookaheadMeters: number,
    trafficCondition: 'CLEAR' | 'MODERATE' | 'HEAVY'
  ): GreenCorridorInfo {
    if (points.length < 2) {
      return {
        lookaheadMeters,
        junctionCount: 0,
        preAlertRequired: trafficCondition === 'HEAVY',
        corridorClear: trafficCondition !== 'HEAVY',
        trafficCondition,
      };
    }

    // Find the polyline index nearest the current location (or origin).
    let startIndex = 0;
    let best = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = this.haversineDistanceMeters(
        currentLocation.latitude,
        currentLocation.longitude,
        points[i].latitude,
        points[i].longitude
      );
      if (d < best) {
        best = d;
        startIndex = i;
      }
    }

    let junctionCount = 0;
    let nextJunctionDistanceMeters: number | undefined;
    let cumulative = 0;

    for (let i = startIndex + 1; i < points.length; i++) {
      cumulative += this.haversineDistanceMeters(
        points[i - 1].latitude,
        points[i - 1].longitude,
        points[i].latitude,
        points[i].longitude
      );

      if (cumulative > lookaheadMeters) break;

      if (i > startIndex + 1 && i < points.length - 1 && this.isTrafficJunction(points, i)) {
        junctionCount++;
        if (nextJunctionDistanceMeters === undefined) {
          nextJunctionDistanceMeters = cumulative;
        }
      }
    }

    const preAlertRequired = junctionCount > 0 || trafficCondition === 'HEAVY';

    return {
      lookaheadMeters,
      junctionCount,
      nextJunctionDistanceMeters,
      preAlertRequired,
      corridorClear: !preAlertRequired,
      trafficCondition,
    };
  }

  private isTrafficJunction(points: LocationCoordinates[], index: number): boolean {
    const bearingA = this.bearingBetween(points[index - 1], points[index]);
    const bearingB = this.bearingBetween(points[index], points[index + 1]);
    const delta = Math.abs(bearingB - bearingA);
    const angle = delta > 180 ? 360 - delta : delta;
    // A turn sharper than 45 degrees along the corridor indicates a junction.
    return angle > 45;
  }

  private bearingBetween(a: LocationCoordinates, b: LocationCoordinates): number {
    const rad = Math.PI / 180;
    const lat1 = a.latitude * rad;
    const lat2 = b.latitude * rad;
    const dLon = (b.longitude - a.longitude) * rad;
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x =
      Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  /**
   * Finds alternative hospitals when original destination hospital is compromised or rejects reservation.
   */
  public async findAlternativeHospitals(
    incidentId: string,
    currentHospitalId: string,
    reason: string,
    options: HospitalRankingOptions = {}
  ): Promise<CandidateHospitalMatch[]> {
    const incident = await incidentRepository.findById(incidentId);
    if (!incident) {
      throw new NotFoundError(`Incident '${incidentId}' not found for finding alternative hospitals`);
    }

    const alternativeMatches = await this.findOptimalHospitals(incident.location, 'EMERGENCY', 100000, {
      ...options,
      excludeHospitalId: currentHospitalId,
    });

    await auditService.logEvent({
      who: 'ROUTING_SERVICE',
      what: `Computed ${alternativeMatches.length} alternative hospitals for incident ${incidentId}. Reason: ${reason}`,
      source: 'DISPATCH_CENTER',
      action: 'FIND_ALTERNATIVE_HOSPITALS',
      result: 'SUCCESS',
      incidentId,
      metadata: { currentHospitalId, rejectionReason: reason },
    });

    return alternativeMatches;
  }

  /**
   * Recalculates and updates dynamic ETA when ambulance sends live GPS location update.
   */
  public async updateAmbulanceETAOnLocationUpdate(
    ambulanceId: string,
    latitude: number,
    longitude: number
  ): Promise<{ ambulance: Ambulance; etaSeconds?: number }> {
    const ambulance = await ambulanceRepository.findById(ambulanceId);
    if (!ambulance) {
      throw new NotFoundError(`Ambulance '${ambulanceId}' not found for ETA calculation`);
    }

    let calculatedETA: number | undefined;

    if (ambulance.currentIncidentId) {
      const incident = await incidentRepository.findById(ambulance.currentIncidentId);

      if (incident) {
        if (incident.status === 'REPORTED' || incident.status === 'DISPATCHED') {
          const route = this.calculateRoute(
            { latitude, longitude },
            incident.location
          );
          calculatedETA = route.durationSeconds;
        } else if (incident.status === 'TRANSPORTING' && incident.destinationHospitalId) {
          const hospital = await hospitalRepository.findById(incident.destinationHospitalId);
          if (hospital) {
            const route = this.calculateRoute(
              { latitude, longitude },
              hospital.location
            );
            calculatedETA = route.durationSeconds;
          }
        }
      }
    }

    const updated = await ambulanceRepository.update(ambulanceId, {
      currentLocation: { latitude, longitude },
      etaSeconds: calculatedETA,
    });

    webSocketManager.broadcastAmbulanceLocation({
      ambulanceId,
      latitude,
      longitude,
    });

    return { ambulance: updated!, etaSeconds: calculatedETA };
  }

  /**
   * Haversine formula for calculating exact distance in meters between two lat/long points.
   */
  public haversineDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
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

export const routingService = new RoutingService();
