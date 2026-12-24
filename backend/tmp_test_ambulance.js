const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function test() {
  try {
    const amb = await prisma.ambulance.create({
      data: {
        id: 'TEST-AMB-' + Date.now(),
        vehicleNumber: 'TEST-VEH-' + Date.now(),
        driverName: 'Test',
        driverPhone: '000',
        status: 'AVAILABLE',
        fleetTier: 'BLS',
        hasVentilator: false,
        hasDefibrillator: false,
      }
    });
    console.log('AMBULANCE SUCCESS:', amb.id);
    
    const user = await prisma.user.create({
      data: {
        username: 'TEST-USER-' + Date.now(),
        passwordHash: 'x',
        role: 'AMBULANCE_DRIVER',
        ambulanceId: amb.id,
      }
    });
    console.log('USER SUCCESS:', user.id);
    
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.ambulance.delete({ where: { id: amb.id } });
  } catch (e) {
    console.log('ERROR:', e.code, e.message);
  } finally {
    await prisma.$disconnect();
  }
}
test();
