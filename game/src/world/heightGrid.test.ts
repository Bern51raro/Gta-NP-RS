import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../physics/physics';
import { HeightGrid } from './heightGrid';
import { createTerrainCollider } from './terrainCollider';

// Terreno de teste 6x5 com alturas diferentes em cada ponto
const info = { minX: -20, minZ: -10, passo: 8, nx: 6, nz: 5, arquivo: '' };
const heights = new Float32Array(info.nx * info.nz).map((_, k) => Math.sin(k * 1.7) * 4 + (k % 6));
const grid = new HeightGrid(info, heights);

describe('HeightGrid', () => {
  it('nos pontos da grade devolve a própria altura', () => {
    expect(grid.sample(-20 + 8 * 2, -10 + 8 * 3)).toBeCloseTo(grid.at(2, 3), 5);
  });

  it('entre pontos fica entre o mínimo e o máximo dos vizinhos', () => {
    const h = grid.sample(-20 + 8 * 1.3, -10 + 8 * 2.6);
    const n = [grid.at(1, 2), grid.at(2, 2), grid.at(1, 3), grid.at(2, 3)];
    expect(h).toBeGreaterThanOrEqual(Math.min(...n) - 1e-4);
    expect(h).toBeLessThanOrEqual(Math.max(...n) + 1e-4);
  });
});

describe('colisor do terreno', () => {
  let p: Physics;
  beforeAll(async () => {
    p = await Physics.create();
    createTerrainCollider(p, grid);
    p.step(1 / 60);
  });

  it('o chão da física bate com a altura da malha', () => {
    for (const [fx, fz] of [[0.5, 0.5], [2.2, 1.7], [4.9, 3.1], [1, 3], [3.7, 0.2]]) {
      const x = info.minX + fx * info.passo;
      const z = info.minZ + fz * info.passo;
      const ray = new p.rapier.Ray({ x, y: 100, z }, { x: 0, y: -1, z: 0 });
      const hit = p.world.castRay(ray, 200, true);
      expect(hit).not.toBeNull();
      expect(100 - hit!.timeOfImpact).toBeCloseTo(grid.sample(x, z), 2);
    }
  });
});
