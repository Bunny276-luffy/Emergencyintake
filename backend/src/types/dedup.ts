export interface DedupSOSInput {
  id: string;
  latitude: number;
  longitude: number;
  emergencyType?: string;
  description?: string;
  status?: string;
  createdAt?: string | Date;
  alsRequired?: boolean;
}

export interface DedupResult {
  action: 'DUPLICATE' | 'NEW' | 'EXISTING';
  incidentId: string;
  anchorId: string;
  duplicateOfId?: string;
  witnessCount: number;
  distanceMeters?: number;
  ageSeconds?: number;
  auditEntry?: {
    id: string;
    action: string;
    result: string;
  };
}

export interface SOSAnchorRecord {
  id: string;
  incidentId: string;
  lat: number;
  lon: number;
  cellKey: string;
  anchoredAt: Date;
  duplicateOfId?: string;
  witnessCount: number;
}
