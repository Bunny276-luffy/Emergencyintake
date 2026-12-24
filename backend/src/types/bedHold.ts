export interface BedHoldRecord {
  id: string;
  incidentId: string;
  hospitalId: string;
  bedType: string;
  status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'RELEASED' | 'REJECTED';
  expiresAt: Date;
  confirmedAt?: Date;
  createdAt: Date;
  reservationId?: string;
}

export interface BedHoldCreationInput {
  incidentId: string;
  hospitalId: string;
  bedType: 'EMERGENCY' | 'ICU' | 'GENERAL';
  reservationId?: string;
  expiresAt?: Date;
}

export interface BedHoldCreationResult {
  reservation: import('../types/reservation').BedReservation;
  hold: BedHoldRecord;
}

export interface BedHoldSweepResult {
  released: Array<{ holdId: string; reservationId?: string; hospitalId: string }>;
  count: number;
}
