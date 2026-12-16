import type { CityData } from './cityData';

export interface RoadSpot {
  x: number;
  y: number;
  z: number;
  /** direção da rua (0 = +Z) */
  yaw: number;
}

/**
 * Vagas junto ao meio-fio da direita perto de um lugar, para estacionar carros. Ignora ruas de pedestre e de terra.
 */
export function roadSpotsNear(city: CityData, x: number, z: number, radius: number, count: number, minGap = 14): RoadSpot[] {
  const found: (RoadSpot & { d: number })[] = [];
  for (const r of city.ruas) {
    if (r.pedestre || r.terra || r.largura < 5) continue;
    const p = r.pontos;
    for (let k = 0; k < p.length / 2 - 1; k += 3) {
      const px = p[k * 2], pz = p[k * 2 + 1];
      const d = Math.hypot(px - x, pz - z);
      if (d > radius) continue;
      const dx = p[k * 2 + 2] - px, dz = p[k * 2 + 3] - pz;
      const len = Math.hypot(dx, dz) || 1;
      // estacionado junto ao meio-fio da direita (direita de quem anda para (dx, dz) = (-dz, dx))
      const off = r.largura / 2 - 1.1;
      const sx = (-dz / len) * off, sz = (dx / len) * off;
      found.push({ x: px + sx, y: r.alturas[k], z: pz + sz, yaw: Math.atan2(dx, dz), d });
    }
  }
  found.sort((a, b) => a.d - b.d);
  const out: RoadSpot[] = [];
  for (const f of found) {
    if (out.some((o) => Math.hypot(o.x - f.x, o.z - f.z) < minGap)) continue;
    out.push({ x: f.x, y: f.y, z: f.z, yaw: f.yaw });
    if (out.length >= count) break;
  }
  return out;
}
