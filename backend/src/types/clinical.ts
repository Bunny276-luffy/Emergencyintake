export type ClinicalSource = 'PARAMEDIC' | 'IoT' | 'AI_ESTIMATION';

export interface ClinicalVitalsInput {
  incidentId: string;
  heartRate: number;
  respiratoryRate: number;
  spo2: number;
  systolicBp: number;
  diastolicBp?: number;
  temperatureCelsius: number;
  gcs: number;
  conscious?: 'ALERT' | 'CONFUSIONAL' | 'RESPONSIVE_TO_PAIN' | 'UNRESPONSIVE';
  oxygenSupplemented?: boolean;
  age?: number;
  incidentType?: string;
  source?: ClinicalSource;
}

export interface NEWS2Components {
  respiratoryRate: number;
  spo2: number;
  systolicBloodPressure: number;
  heartRate: number;
  consciousness: number;
  temperature: number;
}

export interface ClinicalScoreResult {
  news2: number;
  shockIndex: number;
  floorTier: 'BLS' | 'ALS' | 'CRITICAL';
  alsRequired: boolean;
  critical: boolean;
  mlReachable: boolean;
  safetyFloorApplied: boolean;
  modelVersion: string;
  components: NEWS2Components;
  input: ClinicalVitalsInput;
  observedAt: string;
}

export interface MLSafetyScore {
  news2: number;
  shockIndex: number;
  floorTier?: 'BLS' | 'ALS' | 'CRITICAL' | string;
  alsRequired?: boolean;
  critical?: boolean;
  modelVersion: string;
}
