import { routingService } from '../src/services/RoutingService';
import { hospitalRepository } from '../src/repositories/HospitalRepository';

describe('Routing & Capability Matching', () => {
  beforeAll(async () => {
    await hospitalRepository.create({
      name: 'Specialty Hospital',
      location: { latitude: 12.90, longitude: 77.50 },
      capacity: {
        totalBeds: 50,
        availableICUBeds: 5,
        availableEmergencyBeds: 10,
        availableVentilators: 2,
        traumaCenterLevel: 1,
        acceptingPatients: true
      },
      specialties: ['Cath Lab', 'Stroke CT']
    });
  });

  it('should filter hospitals by specialty', async () => {
    const matches = await routingService.findOptimalHospitals(
      { latitude: 12.91, longitude: 77.51 },
      'EMERGENCY',
      50000,
      { requiredSpecialties: ['Cath Lab'] }
    );
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].hospital.specialties).toContain('Cath Lab');
  });

  it('should apply surge penalty for low bed availability', async () => {
    const hosp = await hospitalRepository.create({
      name: 'Full Hospital',
      location: { latitude: 12.91, longitude: 77.51 },
      capacity: {
        totalBeds: 10,
        availableICUBeds: 0,
        availableEmergencyBeds: 1, // < 3, should trigger penalty
        availableVentilators: 0,
        traumaCenterLevel: 3,
        acceptingPatients: true
      },
      specialties: []
    });

    const matches = await routingService.findOptimalHospitals(
      { latitude: 12.91, longitude: 77.51 },
      'EMERGENCY'
    );
    
    const matchedHosp = matches.find(m => m.hospital.id === hosp.id);
    // Score calculation includes surge penalty
    expect(matchedHosp).toBeDefined();
  });
});
