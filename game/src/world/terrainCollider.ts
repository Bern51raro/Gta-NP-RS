import type { Physics } from '../physics/physics';
import type { HeightGrid } from './heightGrid';

/**
 * Colisor de terreno do Rapier (heightfield) igual à malha desenhada.
 * O Rapier guarda as alturas por coluna: linhas = eixo Z, colunas = eixo X.
 */
export function createTerrainCollider(physics: Physics, grid: HeightGrid) {
  const { nx, nz, minX, minZ } = grid.info;
  const rows = nz - 1;
  const cols = nx - 1;
  const data = new Float32Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) data[i * nz + j] = grid.at(i, j);
  const R = physics.rapier;
  const desc = R.ColliderDesc.heightfield(rows, cols, data, { x: grid.width, y: 1, z: grid.depth })
    .setTranslation(minX + grid.width / 2, 0, minZ + grid.depth / 2)
    .setFriction(0.9);
  return physics.world.createCollider(desc);
}
