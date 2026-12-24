import { deduplicationService } from '../src/services/DeduplicationService';
import { incidentRepository } from '../src/repositories/IncidentRepository';

describe('DeduplicationService', () => {
  let incidentId: string;

  beforeAll(async () => {
    const inc = await incidentRepository.create({
      emergencyType: 'ACCIDENT',
      location: { latitude: 12.971, longitude: 77.591 },
      description: 'Test Incident for Dedup'
    });
    incidentId = inc.id;
    // Anchor the original incident so nearby SOS reports can be clustered as duplicates
    await deduplicationService.processSOS({
      id: incidentId,
      latitude: 12.971,
      longitude: 77.591,
      emergencyType: 'ACCIDENT',
      description: 'Test Incident for Dedup'
    });
  });

  it('should identify a duplicate incident within 200m and 10 mins', async () => {
    const duplicateId = await deduplicationService.findDuplicateIncident({
      id: 'dedup-near-1',
      latitude: 12.9715,
      longitude: 77.5915
    });
    expect(duplicateId).toBe(incidentId);
  });

  it('should not identify an incident outside 200m as a duplicate', async () => {
    const farId = await deduplicationService.findDuplicateIncident({
      id: 'dedup-far-1',
      latitude: 12.98,
      longitude: 77.60
    });
    expect(farId).toBeNull();
  });
});
