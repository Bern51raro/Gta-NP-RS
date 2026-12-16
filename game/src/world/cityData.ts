/** Formato de public/map/cidade.json, gerado por tools/mapgen/generate.mjs. */
export interface Rua {
  id: string;
  tipo: string;
  nome?: string;
  largura: number;
  calcada: number;
  maoUnica?: boolean;
  terra?: boolean;
  pedestre?: boolean;
  ponte?: boolean;
  /** x0, z0, x1, z1, … em metros */
  pontos: number[];
  /** Altura de cada ponto (m) */
  alturas: number[];
  /** Segmentos sem calçada (cruzamentos): [lado esquerdo, lado direito] */
  semCalcada?: [number[], number[]];
}

export interface Area {
  id: string;
  tipo: 'parque' | 'praca' | 'quadra' | 'grama' | 'cemiterio' | 'agua' | 'mata' | 'industrial' | 'estacionamento';
  nome?: string;
  contorno: number[];
  /** Só lagos: altura da água (o gerador escava a bacia abaixo dela). */
  nivel?: number;
}

export interface Predio {
  id: string;
  tipo: string;
  nome?: string;
  gerado?: boolean;
  altura: number;
  base: number;
  /** x, z em ordem anti-horária vista de cima */
  contorno: number[];
}

export interface Poi {
  id: string;
  tipo: string;
  nome: string;
  x: number;
  y: number;
  z: number;
  predio?: string;
}

export interface Marco {
  nome: string;
  x: number;
  y: number;
  z: number;
}

export interface TerrenoInfo {
  minX: number;
  minZ: number;
  passo: number;
  nx: number;
  nz: number;
  arquivo: string;
}

export interface CityData {
  versao: number;
  altitudeZero: number;
  limites: { minX: number; maxX: number; minZ: number; maxZ: number };
  terreno: TerrenoInfo;
  ruas: Rua[];
  areas: Area[];
  predios: Predio[];
  pois: Poi[];
  marcos: Marco[];
  creditos: string;
}

export async function loadCityData(): Promise<{ city: CityData; heights: Float32Array }> {
  const base = import.meta.env.BASE_URL + 'map/';
  const city = (await (await fetch(base + 'cidade.json')).json()) as CityData;
  const buf = await (await fetch(base + city.terreno.arquivo)).arrayBuffer();
  return { city, heights: new Float32Array(buf) };
}
