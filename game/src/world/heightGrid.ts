import type { TerrenoInfo } from './cityData';

/**
 * Grade de alturas do terreno (linha j = eixo Z, coluna i = eixo X).
 * Interpola igual aos triângulos da malha, para objetos ficarem colados no chão.
 */
export class HeightGrid {
  constructor(
    readonly info: TerrenoInfo,
    readonly heights: Float32Array,
  ) {
    if (heights.length !== info.nx * info.nz) throw new Error('Tamanho do terreno não confere');
  }

  get width(): number {
    return (this.info.nx - 1) * this.info.passo;
  }

  get depth(): number {
    return (this.info.nz - 1) * this.info.passo;
  }

  at(i: number, j: number): number {
    const { nx, nz } = this.info;
    i = Math.max(0, Math.min(nx - 1, i));
    j = Math.max(0, Math.min(nz - 1, j));
    return this.heights[j * nx + i];
  }

  /** Altura do chão em (x, z), seguindo a mesma diagonal dos triângulos da malha. */
  sample(x: number, z: number): number {
    const { minX, minZ, passo, nx, nz } = this.info;
    const fx = Math.max(0, Math.min(nx - 1.0001, (x - minX) / passo));
    const fz = Math.max(0, Math.min(nz - 1.0001, (z - minZ) / passo));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const h00 = this.at(i, j), h10 = this.at(i + 1, j), h01 = this.at(i, j + 1), h11 = this.at(i + 1, j + 1);
    // Triângulos (00,01,10) e (10,01,11): diagonal de (i+1, j) a (i, j+1)
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }
}
