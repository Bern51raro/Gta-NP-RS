import { describe, expect, it } from 'vitest';
import { Physics } from '../physics/physics';
import { HATCH, SEDAN } from './specs';
import { NEUTRO, VehiclePhysics, type DriveInput } from './vehiclePhysics';

const DT = 1 / 60;
const wheels = (wb: number) => [
  { x: 0.68, y: 0.3, z: wb / 2 },
  { x: -0.68, y: 0.3, z: wb / 2 },
  { x: 0.68, y: 0.3, z: -wb / 2 },
  { x: -0.68, y: 0.3, z: -wb / 2 },
];

async function drive(spec: typeof HATCH, wb: number, input: DriveInput, seconds: number) {
  const p = await Physics.create();
  p.world.createCollider(p.rapier.ColliderDesc.cuboid(2000, 0.1, 2000).setTranslation(0, -0.1, 0));
  const car = new VehiclePhysics(p, spec, wheels(wb), { x: 0, y: 0.3, z: 0 });
  for (let i = 0; i < seconds / DT; i++) {
    car.fixedUpdate(DT, input);
    p.step(DT);
  }
  return car;
}

describe.each([
  ['hatch', HATCH, 2.47],
  ['sedã', SEDAN, 2.6],
])('carro popular: %s', (_n, spec, wb) => {
  it('acelera de 0 a mais de 50 km/h em 6 s, sem passar da máxima', async () => {
    const car = await drive(spec, wb, { ...NEUTRO, acelerador: 1 }, 6);
    expect(car.forwardSpeed * 3.6).toBeGreaterThan(50);
    expect(car.forwardSpeed).toBeLessThanOrEqual(spec.velocidadeMaxima + 1);
  });

  it('não capota numa curva fechada', async () => {
    const car = await drive(spec, wb, { ...NEUTRO, acelerador: 0.8, direcao: 1 }, 5);
    const q = car.body.rotation();
    expect(1 - 2 * (q.x * q.x + q.z * q.z)).toBeGreaterThan(0.8);
  });
});
