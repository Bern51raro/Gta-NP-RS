/**
 * Conversão de latitude/longitude para metros locais.
 * Eixos do jogo: +X = leste, +Z = sul, +Y = para cima (padrão do Three.js,
 * com a câmera olhando para -Z = norte no início).
 * Para uma área de poucos km, a projeção equiretangular local tem erro
 * bem abaixo de 1 m, então não precisa de biblioteca de projeção.
 */
export const EARTH_RADIUS = 6_371_008.8; // raio médio (m)

export interface LatLon {
  lat: number;
  lon: number;
}

export interface LocalXZ {
  x: number;
  z: number;
}

const DEG = Math.PI / 180;

export function makeProjection(origin: LatLon) {
  const cosLat = Math.cos(origin.lat * DEG);
  return {
    toLocal(p: LatLon): LocalXZ {
      return {
        x: (p.lon - origin.lon) * DEG * EARTH_RADIUS * cosLat,
        z: -(p.lat - origin.lat) * DEG * EARTH_RADIUS,
      };
    },
    toLatLon(p: LocalXZ): LatLon {
      return {
        lat: origin.lat - p.z / (EARTH_RADIUS * DEG),
        lon: origin.lon + p.x / (EARTH_RADIUS * DEG * cosLat),
      };
    },
  };
}

export interface Bounds {
  sul: number;
  norte: number;
  oeste: number;
  leste: number;
}

/** Tamanho da área em metros (largura leste-oeste, altura norte-sul). */
export function boundsSizeMeters(b: Bounds): { largura: number; altura: number } {
  const midLat = (b.sul + b.norte) / 2;
  return {
    largura: (b.leste - b.oeste) * DEG * EARTH_RADIUS * Math.cos(midLat * DEG),
    altura: (b.norte - b.sul) * DEG * EARTH_RADIUS,
  };
}

export function contains(b: Bounds, p: LatLon): boolean {
  return p.lat >= b.sul && p.lat <= b.norte && p.lon >= b.oeste && p.lon <= b.leste;
}
