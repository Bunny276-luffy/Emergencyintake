import { dispatchService } from '../src/services/DispatchService';
import { transactionManager } from '../src/repositories/TransactionManager';
import { prisma, dbService } from '../src/config/database';
import { incidentRepository } from '../src/repositories/IncidentRepository';
import { hospitalRepository } from '../src/repositories/HospitalRepository';

describe('BedHold & Sweeper', () => {
  let incidentId: string;
  let hospitalId: string;

  beforeAll(async () => {
    await dbService.checkDatabaseHealth();
    const hosp = await hospitalRepository.create({
      name: 'BedHold Hospital',
      location: { latitude: 12.95, longitude: 77.55 },
      capacity: {
        totalBeds: 20,
        availableICUBeds: 5,
        availableEmergencyBeds: 5,
        availableVentilators: 2,
        traumaCenterLevel: 1,
        acceptingPatients: true
      },
      specialties: []
    });
    hospitalId = hosp.id;
 
    const inc = await incidentRepository.create({
      emergencyType: 'MEDICAL',
      location: { latitude: 12.951, longitude: 77.551 },
      description: 'BedHold Test'
    });
    incidentId = inc.id;
  });

  it('should create a BedHold with 20-min TTL when reservation is requested', async () => {
    const reservation = await dispatchService.createHospitalReservation(incidentId, hospitalId, 'EMERGENCY');
    
    const hold = await prisma.bedHold.findFirst({
      where: { incidentId, hospitalId }
    });
    
    expect(hold).toBeDefined();
    expect(hold?.status).toBe('PENDING');
    expect(new Date(hold!.expiresAt).getTime()).toBeGreaterThan(Date.now() + 19 * 60 * 1000);
  });

  it('should release expired holds via sweeper', async () => {
    // Manually create an expired hold
    await prisma.bedHold.create({
      data: {
        incidentId,
        hospitalId,
        bedType: 'ICU',
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 1000)
      }
    });

    const count = await transactionManager.sweepExpiredHolds();
    expect(count).toBeGreaterThanOrEqual(1);

    const expiredHold = await prisma.bedHold.findFirst({
      where: { status: 'EXPIRED' }
    });
    expect(expiredHold).toBeDefined();
  });
});
