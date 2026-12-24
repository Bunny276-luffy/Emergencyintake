import { clinicalSafetyService } from '../src/services/ClinicalSafetyService';
import { incidentRepository } from '../src/repositories/IncidentRepository';

describe('ClinicalSafetyService', () => {
  let incidentId: string;

  beforeAll(async () => {
    const inc = await incidentRepository.create({
      emergencyType: 'MEDICAL',
      location: { latitude: 12.97, longitude: 77.59 },
      description: 'Test Vitals'
    });
    incidentId = inc.id;
  });

  it('should require ALS for high NEWS2 score', async () => {
    const vitals = {
      heartRate: 140, // +3
      respiratoryRate: 30, // +3
      spo2: 90, // +3
      systolicBp: 80, // +3
      temperatureCelsius: 37,
      gcs: 15,
      oxygenSupplemented: false
    };
    
    const score = await clinicalSafetyService.score(
      { incidentId, ...vitals },
      { source: 'PARAMEDIC' }
    );
    expect(score.news2).toBeGreaterThanOrEqual(12);
    expect(score.alsRequired).toBe(true);
    expect(score.floorTier).toBe('CRITICAL');

    const updatedInc = await incidentRepository.findById(incidentId);
    expect(updatedInc?.alsRequired).toBe(true);
  });

  it('should require ALS for high Shock Index', async () => {
    const vitals = {
      heartRate: 110,
      respiratoryRate: 18,
      spo2: 98,
      systolicBp: 95, // Shock Index = 110/95 > 1.1
      temperatureCelsius: 37,
      gcs: 15,
      oxygenSupplemented: false
    };
    
    const score = await clinicalSafetyService.score(
      { incidentId, ...vitals },
      { source: 'IoT' }
    );
    expect(score.alsRequired).toBe(true);
  });
});
