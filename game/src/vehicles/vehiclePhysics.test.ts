import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../physics/physics';
import { ESPORTIVO } from './specs';
import { NEUTRO, VehiclePhysics, type DriveInput } from './vehiclePhysics';

// Rodas do modelo esportivo já no sistema do carro (+Z frente)
const WHEELS = [
  { x: 0.84, y: 0.36, z: 1.15 },
  { x: -0.83, y: 0.36, z: 1.15 },
  { x: 0.82, y: 0.36, z: -1.5 },
  { x: -0.82, y: 0.36, z: -1.5 },
];
const DT = 1 / 60;

function setup() {
  return Physics.create().then((p) => {
    const R = p.rapier;
    p.world.createCollider(R.ColliderDesc.cuboid(2000, 0.1, 2000).setTranslation(0, -0.1, 0));
    const car = new VehiclePhysics(p, ESPORTIVO, WHEELS, { x: 0, y: 0.3, z: 0 });
    return { p, car };
  });
}

function run(p: Physics, car: VehiclePhysics, input: DriveInput, seconds: number) {
  for (let i = 0; i < seconds / DT; i++) {
    car.fixedUpdate(DT, input);
    p.step(DT);
  }
}

describe('física do carro', () => {
  let p: Physics;
  let car: VehiclePhysics;
  beforeAll(async () => ({ p, car } = await setup()));

  it('fica parado apoiado nas rodas', () => {
    run(p, car, NEUTRO, 2);
    const t = car.body.translation();
    expect(Math.abs(car.forwardSpeed)).toBeLessThan(0.1);
    expect(t.y).toBeGreaterThan(-0.2);
    expect(t.y).toBeLessThan(0.3);
    for (let i = 0; i < 4; i++) expect(car.controller.wheelIsInContact(i)).toBe(true);
  });

  it('acelera para a frente (+Z)', () => {
    const z0 = car.body.translation().z;
    run(p, car, { ...NEUTRO, acelerador: 1 }, 4);
    const kmh = car.forwardSpeed * 3.6;
    expect(car.body.translation().z).toBeGreaterThan(z0 + 10);
    expect(kmh).toBeGreaterThan(40);
    expect(kmh).toBeLessThan(160);
  });

  it('vira para a direita (-X) com direção positiva', () => {
    const x0 = car.body.translation().x;
    run(p, car, { ...NEUTRO, acelerador: 0.5, direcao: 1 }, 1.5);
    expect(car.body.translation().x).toBeLessThan(x0 - 1);
  });

  it('freia até parar', () => {
    run(p, car, { ...NEUTRO, freio: 1 }, 0.1);
    let t = 0;
    while (car.forwardSpeed > 0.5 && t < 8) {
      run(p, car, { ...NEUTRO, freio: 1 }, 0.1);
      t += 0.1;
    }
    expect(t).toBeLessThan(6);
  });

  it('não capota numa curva fechada a 60 km/h', async () => {
    const s = await setup();
    run(s.p, s.car, { ...NEUTRO, acelerador: 1 }, 3);
    run(s.p, s.car, { ...NEUTRO, acelerador: 0.6, direcao: 1 }, 3);
    const q = s.car.body.rotation();
    // componente "para cima" do carro ainda aponta para cima
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
    expect(upY).toBeGreaterThan(0.8);
  });
});
