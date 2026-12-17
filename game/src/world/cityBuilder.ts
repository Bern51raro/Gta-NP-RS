import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import type { Area, CityData, Predio, Rua } from './cityData';
import { HeightGrid } from './heightGrid';
import { createTerrainCollider } from './terrainCollider';
import * as tex from './textures';
import type { ArvoreId, CityKit } from './buildingKit';

/** Tamanho dos blocos de malha: cada bloco é desenhado só se estiver na tela. */
const CHUNK = 384;
const ROAD_LIFT = 0.1; // asfalto acima da superfície calculada
const CURB = 0.15; // altura do meio-fio
const FLOOR_H = 3.2; // altura de um andar (m)
const FACADE_W = 4; // largura de um módulo de fachada (m)

/** Acumula triângulos de um tipo de malha, separados por bloco. */
class Bucket {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c?: THREE.Color): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    if (c) this.col.push(c.r, c.g, c.b);
    return this.pos.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

class Chunks {
  private map = new Map<string, Bucket>();
  get(kind: string, x: number, z: number): Bucket {
    const key = `${kind}|${Math.floor(x / CHUNK)}|${Math.floor(z / CHUNK)}`;
    let b = this.map.get(key);
    if (!b) this.map.set(key, (b = new Bucket()));
    return b;
  }
  /** [tipo de malha, bloco X, bloco Z, triângulos] */
  *entries(): Generator<[string, number, number, Bucket]> {
    for (const [key, b] of this.map) {
      const [kind, i, j] = key.split('|');
      yield [kind, Number(i), Number(j), b];
    }
  }
}

export interface BuiltCity {
  group: THREE.Group;
  grid: HeightGrid;
  stats: { ruas: number; predios: number; arvores: number };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pointInPoly(x: number, z: number, p: number[]): boolean {
  let ins = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

function bbox(p: number[]) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < p.length; k += 2) {
    x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]);
    z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]);
  }
  return { x0, x1, z0, z1 };
}

const AREA_COLOR: Partial<Record<Area['tipo'], number>> = {
  parque: 0x5f9e4a,
  praca: 0x6aa853,
  grama: 0x7fb35c,
  mata: 0x557f42,
  cemiterio: 0x8d9a80,
  quadra: 0xb08a5a,
  industrial: 0x9a968c,
  estacionamento: 0x7a7a78,
  agua: 0x4f6b5a,
};

// Cores de parede típicas da serra gaúcha: branco, creme, tons pastéis, enxaimel claro
const WALL_COLORS = [0xf2efe6, 0xeee3c8, 0xe8d9b5, 0xf0e1d0, 0xd9e2e6, 0xe6d3c3, 0xcfd8c4, 0xf5f0e8, 0xe3c9a8, 0xd8c3a5];
const ROOF_COLORS = [0x9c4a32, 0xa65a3a, 0x8a3f2b, 0x6b6b6b, 0x7d4436];

export interface CityExclusions {
  /** Prédios que não devem ser montados (um marco entra no lugar). */
  predios: Set<string>;
  /** Círculos sem árvores (ex.: Labirinto Verde). */
  circulos: { x: number; z: number; r: number }[];
}

/**
 * Monta toda a cidade: terreno, ruas, áreas, prédios, árvores e colisões.
 * Com o kit de modelos (buildingKit), prédios retangulares e árvores usam os modelos do Blender.
 */
export function buildCity(
  city: CityData,
  heights: Float32Array,
  physics: Physics,
  renderer: THREE.WebGLRenderer,
  excluir: CityExclusions = { predios: new Set(), circulos: [] },
  kit: CityKit | null = null,
): BuiltCity {
  const group = new THREE.Group();
  group.name = 'cidade';
  const grid = new HeightGrid(city.terreno, heights);
  const chunks = new Chunks();
  const R = physics.rapier;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const tune = (t: THREE.Texture) => ((t.anisotropy = maxAniso), t);

  // ------------------------------------------------------------ terreno
  const { nx, nz, minX, minZ, passo } = city.terreno;
  const colors = new Array<THREE.Color>(nx * nz);
  const grass = new THREE.Color(0x6e9e4e);
  const grassDry = new THREE.Color(0x8fa560);
  const areasSorted = [...city.areas].sort((a, b) => (a.tipo === 'mata' ? -1 : 0) - (b.tipo === 'mata' ? -1 : 0));
  const areaBoxes = areasSorted.map((a) => ({ a, b: bbox(a.contorno) }));
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = minX + i * passo, z = minZ + j * passo;
      // variação suave de cor para o gramado não parecer um tapete
      const n = Math.sin(x * 0.013) * Math.cos(z * 0.011) * 0.5 + 0.5;
      const c = grass.clone().lerp(grassDry, n * 0.6);
      for (const { a, b } of areaBoxes) {
        if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
        const col = AREA_COLOR[a.tipo];
        if (col !== undefined && pointInPoly(x, z, a.contorno)) c.set(col);
      }
      colors[j * nx + i] = c;
    }
  const normalAt = (i: number, j: number) => {
    const hL = grid.at(i - 1, j), hR = grid.at(i + 1, j), hD = grid.at(i, j - 1), hU = grid.at(i, j + 1);
    return new THREE.Vector3(hL - hR, 2 * passo, hD - hU).normalize();
  };
  const cellsPerChunk = CHUNK / passo;
  for (let cj = 0; cj < nz - 1; cj += cellsPerChunk)
    for (let ci = 0; ci < nx - 1; ci += cellsPerChunk) {
      const b = new Bucket();
      const i1 = Math.min(nx - 1, ci + cellsPerChunk), j1 = Math.min(nz - 1, cj + cellsPerChunk);
      const w = i1 - ci + 1;
      for (let j = cj; j <= j1; j++)
        for (let i = ci; i <= i1; i++) {
          const x = minX + i * passo, z = minZ + j * passo;
          const n = normalAt(i, j);
          b.vertex(x, grid.at(i, j), z, n.x, n.y, n.z, x / 6, z / 6, colors[j * nx + i]);
        }
      for (let j = 0; j < j1 - cj; j++)
        for (let i = 0; i < i1 - ci; i++) {
          const a = j * w + i, bb = a + 1, c = a + w, d = c + 1;
          // mesma diagonal da HeightGrid e do heightfield do Rapier
          b.idx.push(a, c, bb, bb, c, d);
        }
      const geo = b.geometry()!;
      const mesh = new THREE.Mesh(geo, terrainMat);
      mesh.receiveShadow = true;
      mesh.name = 'terreno';
      group.add(mesh);
    }
  createTerrainCollider(physics, grid);

  // ------------------------------------------------------------ ruas
  const roadCollider: { pos: number[]; idx: number[] } = { pos: [], idx: [] };
  const addColliderQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    const o = roadCollider.pos.length / 3;
    roadCollider.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    roadCollider.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };

  const addColliderTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    const o = roadCollider.pos.length / 3;
    roadCollider.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    roadCollider.idx.push(o, o + 1, o + 2);
  };

  for (const r of city.ruas) buildRoad(r, grid, chunks, addColliderQuad);
  buildJunctions(city.ruas, grid, chunks, addColliderTri);

  if (roadCollider.idx.length) {
    physics.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(roadCollider.pos), new Uint32Array(roadCollider.idx)).setFriction(1.0),
    );
  }

  // ------------------------------------------------------------ água
  for (const a of city.areas) {
    if (a.tipo !== 'agua') continue;
    const c = a.contorno;
    const pts: THREE.Vector2[] = [];
    let y = Infinity;
    for (let k = 0; k < c.length; k += 2) {
      pts.push(new THREE.Vector2(c[k], c[k + 1]));
      y = Math.min(y, grid.sample(c[k], c[k + 1]));
    }
    if (a.nivel !== undefined) y = a.nivel - 0.15;
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const b = chunks.get('agua', pts[0].x, pts[0].y);
    const o = b.pos.length / 3;
    for (const p of pts) b.vertex(p.x, y + 0.2, p.y, 0, 1, 0, p.x / 8, p.y / 8);
    for (const t of tris) b.idx.push(o + t[0], o + t[2], o + t[1]);
  }

  // ------------------------------------------------------------ prédios
  kit?.setCity(city);
  for (const p of city.predios) if (!excluir.predios.has(p.id)) buildBuilding(p, grid, chunks, physics, kit);

  // ------------------------------------------------------------ materiais e malhas
  const materials: Record<string, THREE.Material> = {
    asfalto: new THREE.MeshStandardMaterial({ map: tune(tex.makeAsphalt()), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    terra: new THREE.MeshStandardMaterial({ map: tune(tex.makeDirt()), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    calcada: new THREE.MeshStandardMaterial({ map: tune(tex.makeSidewalk()), roughness: 0.95 }),
    faixa: new THREE.MeshStandardMaterial({ color: 0xf2c94c, alphaMap: tex.makeDashes(), transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false }),
    borda: new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    parede: new THREE.MeshStandardMaterial({ map: tune(tex.makeFacade()), vertexColors: true, roughness: 0.85 }),
    telhado: new THREE.MeshStandardMaterial({ map: tune(tex.makeRoofTiles()), vertexColors: true, roughness: 0.8 }),
    laje: new THREE.MeshStandardMaterial({ color: 0x8a8782, roughness: 0.95 }),
    agua: new THREE.MeshStandardMaterial({ color: 0x3d6a86, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85 }),
  };
  for (const [bucketKind, ci, cj, b] of chunks.entries()) {
    const geo = b.geometry();
    if (!geo) continue;
    // "_longe": caixa simples de um prédio que tem modelo do kit; só aparece de longe
    const far = bucketKind.endsWith(FAR);
    const kind = far ? bucketKind.slice(0, -FAR.length) : bucketKind;
    const mesh = new THREE.Mesh(geo, materials[kind]);
    mesh.name = bucketKind;
    mesh.receiveShadow = true;
    mesh.castShadow = kind === 'parede' || kind === 'telhado' || kind === 'laje';
    group.add(mesh);
    if (far) kit?.registerFar(ci, cj, mesh);
  }

  // ------------------------------------------------------------ árvores
  const arvores = plantTrees(city, grid, group, physics, excluir.circulos, kit);
  if (kit) group.add(kit.build());

  return { group, grid, stats: { ruas: city.ruas.length, predios: city.predios.length, arvores } };
}

const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
// a textura de grama entra depois que o canvas existe (no navegador)
if (typeof document !== 'undefined') terrainMat.map = tex.makeGrass();

// ---------------------------------------------------------------- rua
/** Ruas mais importantes ficam um pouquinho por cima nas sobreposições (evita o asfalto "piscar"). */
const PRIORIDADE: Record<string, number> = { trunk: 3, primary: 3, secondary: 2, tertiary: 2, primary_link: 1, tertiary_link: 1 };

function buildRoad(r: Rua, grid: HeightGrid, chunks: Chunks, addCollider: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => void) {
  const p = r.pontos;
  const n = p.length / 2;
  if (n < 2) return;
  const hw = r.largura / 2;
  const kind = r.terra ? 'terra' : r.pedestre ? 'calcada' : 'asfalto';
  const extra = (PRIORIDADE[r.tipo] ?? 0) * 0.008;

  // Normal lateral de cada ponto (média dos segmentos vizinhos), com "meia-esquadria":
  // numa curva fechada a rua não afina nem vira uma ponta de flecha.
  const side: [number, number][] = [];
  const miter: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    side.push([-dz, dx]);
    let m = 1;
    if (k > 0 && k < n - 1) {
      const sx = p[k * 2 + 2] - p[k * 2], sz = p[k * 2 + 3] - p[k * 2 + 1];
      const sl = Math.hypot(sx, sz) || 1;
      const cos = (-sz / sl) * -dz + (sx / sl) * dx;
      m = 1 / Math.max(0.6, cos);
    }
    miter.push(m);
  }
  const dist: number[] = [0];
  for (let k = 1; k < n; k++) dist.push(dist[k - 1] + Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1]));

  // Cada vértice pega a altura do chão no próprio lugar (o chão em volta das ruas já é a
  // superfície das ruas). Assim duas ruas que se cruzam ficam na mesma altura, sem degrau
  // e sem uma "entrar" na outra. Pontes seguem a reta entre as cabeceiras.
  const at = (k: number, off: number, lift: number) => {
    const x = p[k * 2] + side[k][0] * off * miter[k], z = p[k * 2 + 1] + side[k][1] * off * miter[k];
    const y = r.ponte ? r.alturas[k] : grid.sample(x, z);
    return new THREE.Vector3(x, y + lift + extra, z);
  };

  // Faixa contínua entre dois deslocamentos laterais
  const strip = (bucketKind: string, o0: number, o1: number, lift: number, vScale: number, collide: boolean, uSpan = 1, skip?: Set<number>, u0 = 0) => {
    for (let k = 0; k < n - 1; k++) {
      if (skip?.has(k)) continue;
      const mx = (p[k * 2] + p[k * 2 + 2]) / 2, mz = (p[k * 2 + 1] + p[k * 2 + 3]) / 2;
      const b = chunks.get(bucketKind, mx, mz);
      const a0 = at(k, o0, lift), a1 = at(k, o1, lift), b0 = at(k + 1, o0, lift), b1 = at(k + 1, o1, lift);
      const i0 = b.vertex(a0.x, a0.y, a0.z, 0, 1, 0, u0, dist[k] / vScale);
      const i1 = b.vertex(a1.x, a1.y, a1.z, 0, 1, 0, u0 + uSpan, dist[k] / vScale);
      const i2 = b.vertex(b1.x, b1.y, b1.z, 0, 1, 0, u0 + uSpan, dist[k + 1] / vScale);
      const i3 = b.vertex(b0.x, b0.y, b0.z, 0, 1, 0, u0, dist[k + 1] / vScale);
      // ordem para a face ficar virada para cima
      if (o0 < o1) b.quad(i0, i1, i2, i3);
      else b.quad(i0, i3, i2, i1);
      if (collide) addCollider(a0, b0, b1, a1);
    }
  };

  // a pista é dividida em faixas de até 3,5 m para acompanhar o relevo também na largura
  const partes = Math.max(1, Math.ceil(r.largura / 3.5));
  for (let i = 0; i < partes; i++) {
    const o0 = -hw + (r.largura * i) / partes, o1 = -hw + (r.largura * (i + 1)) / partes;
    strip(kind, o0, o1, ROAD_LIFT, r.largura, true, r.largura / 4 / partes, undefined, (r.largura / 4) * (i / partes));
  }

  if (!r.pedestre && !r.terra && r.largura >= 6) {
    if (!r.maoUnica) strip('faixa', -0.08, 0.08, ROAD_LIFT, 6, false);
    if (['primary', 'secondary', 'tertiary', 'trunk'].includes(r.tipo)) {
      // a linha branca da borda some onde outra rua chega (mesmos cortes da calçada)
      const corteE = new Set(r.semCalcada?.[0] ?? []), corteD = new Set(r.semCalcada?.[1] ?? []);
      strip('borda', hw - 0.45, hw - 0.3, ROAD_LIFT, 1, false, 1, corteD);
      strip('borda', -hw + 0.3, -hw + 0.45, ROAD_LIFT, 1, false, 1, corteE);
    }
  }

  if (r.calcada > 0) {
    for (const s of [-1, 1]) {
      const o0 = s * hw, o1 = s * (hw + r.calcada);
      const skip = new Set(r.semCalcada?.[s < 0 ? 0 : 1] ?? []);
      strip('calcada', o0, o1, ROAD_LIFT + CURB, 2, true, r.calcada / 2, skip);
      // face do meio-fio
      for (let k = 0; k < n - 1; k++) {
        if (skip.has(k)) continue;
        const mx = p[k * 2], mz = p[k * 2 + 1];
        const b = chunks.get('calcada', mx, mz);
        const t0 = at(k, o0, ROAD_LIFT + CURB), t1 = at(k + 1, o0, ROAD_LIFT + CURB);
        const d0 = at(k, o0, ROAD_LIFT - 0.05), d1 = at(k + 1, o0, ROAD_LIFT - 0.05);
        const nX = -side[k][0] * s, nZ = -side[k][1] * s;
        const i0 = b.vertex(d0.x, d0.y, d0.z, nX, 0, nZ, 0, 0);
        const i1 = b.vertex(t0.x, t0.y, t0.z, nX, 0, nZ, 0, 0.1);
        const i2 = b.vertex(t1.x, t1.y, t1.z, nX, 0, nZ, 1, 0.1);
        const i3 = b.vertex(d1.x, d1.y, d1.z, nX, 0, nZ, 1, 0);
        if (s > 0) b.quad(i0, i1, i2, i3);
        else b.quad(i0, i3, i2, i1);
      }
    }
  }
}

// ---------------------------------------------------------------- cruzamentos
/**
 * Onde duas ou mais ruas se encontram (ponto em comum no OSM), um disco de asfalto
 * cobre o "buraco" em forma de cunha entre as pontas retas das ruas.
 */
function buildJunctions(
  ruas: Rua[],
  grid: HeightGrid,
  chunks: Chunks,
  addCollider: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => void,
) {
  const nos = new Map<string, { x: number; z: number; raio: number; ruas: number; terra: boolean; ponte: boolean }>();
  for (const r of ruas) {
    if (r.pedestre) continue;
    const p = r.pontos;
    for (let k = 0; k < p.length / 2; k++) {
      const key = `${p[k * 2].toFixed(1)},${p[k * 2 + 1].toFixed(1)}`;
      let no = nos.get(key);
      if (!no) nos.set(key, (no = { x: p[k * 2], z: p[k * 2 + 1], raio: 0, ruas: 0, terra: true, ponte: false }));
      no.ruas++;
      no.raio = Math.max(no.raio, r.largura / 2);
      if (!r.terra) no.terra = false;
      if (r.ponte) no.ponte = true;
    }
  }
  const LADOS = 20;
  for (const no of nos.values()) {
    if (no.ruas < 2 || no.ponte) continue;
    const b = chunks.get(no.terra ? 'terra' : 'asfalto', no.x, no.z);
    const lift = ROAD_LIFT - 0.02;
    const c = new THREE.Vector3(no.x, grid.sample(no.x, no.z) + lift, no.z);
    const ic = b.vertex(c.x, c.y, c.z, 0, 1, 0, c.x / 4, c.z / 4);
    const anel: THREE.Vector3[] = [];
    const ids: number[] = [];
    for (let i = 0; i < LADOS; i++) {
      const a = (i / LADOS) * Math.PI * 2;
      const x = no.x + Math.cos(a) * no.raio, z = no.z + Math.sin(a) * no.raio;
      const v = new THREE.Vector3(x, grid.sample(x, z) + lift, z);
      anel.push(v);
      ids.push(b.vertex(v.x, v.y, v.z, 0, 1, 0, x / 4, z / 4));
    }
    for (let i = 0; i < LADOS; i++) {
      const j = (i + 1) % LADOS;
      // face para cima: centro, próximo, atual (ângulo cresce de +X para +Z)
      b.idx.push(ic, ids[j], ids[i]);
      addCollider(c, anel[j], anel[i]);
    }
  }
}

// ---------------------------------------------------------------- prédio
const FAR = '_longe';

function buildBuilding(p: Predio, grid: HeightGrid, chunks: Chunks, physics: Physics, kit: CityKit | null) {
  const c = p.contorno;
  const n = c.length / 2;
  if (n < 3) return;
  const h = hash(p.id);
  const wall = new THREE.Color(WALL_COLORS[h % WALL_COLORS.length]);
  const roofCol = new THREE.Color(ROOF_COLORS[(h >>> 8) % ROOF_COLORS.length]);

  let gMin = Infinity, gMax = -Infinity;
  for (let k = 0; k < c.length; k += 2) {
    const g = grid.sample(c[k], c[k + 1]);
    gMin = Math.min(gMin, g);
    gMax = Math.max(gMax, g);
  }
  const base = Math.min(p.base, gMin - 0.4);
  const top = gMax + p.altura;
  const cx = c[0], cz = c[1];
  // Com modelo do kit, a caixa abaixo vira a versão "de longe" do prédio
  const sfx = kit?.placeBuilding(p, base, gMax, wall, roofCol, h >>> 4) ? FAR : '';

  // Sentido do contorno (área com sinal) decide para que lado a parede olha
  let area2 = 0;
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    area2 += c[k * 2] * c[k2 * 2 + 1] - c[k2 * 2] * c[k * 2 + 1];
  }
  const ccw = area2 > 0;

  // Paredes
  const wb = chunks.get('parede' + sfx, cx, cz);
  let u = 0;
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    const ax = c[k * 2], az = c[k * 2 + 1], bx = c[k2 * 2], bz = c[k2 * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    // normal para fora da parede
    const sg = ccw ? 1 : -1;
    const nxv = (sg * (bz - az)) / len, nzv = (-sg * (bx - ax)) / len;
    // largura do módulo ajustada para caber um número inteiro de janelas na parede
    const modules = Math.max(1, Math.round(len / FACADE_W));
    const vb = (base - gMax) / FLOOR_H, vt = (top - gMax) / FLOOR_H;
    const i0 = wb.vertex(ax, base, az, nxv, 0, nzv, u, vb, wall);
    const i1 = wb.vertex(bx, base, bz, nxv, 0, nzv, u + modules, vb, wall);
    const i2 = wb.vertex(bx, top, bz, nxv, 0, nzv, u + modules, vt, wall);
    const i3 = wb.vertex(ax, top, az, nxv, 0, nzv, u, vt, wall);
    if (ccw) wb.quad(i0, i3, i2, i1);
    else wb.quad(i0, i1, i2, i3);
    u += modules;
  }

  // Telhado: duas águas nas casas retangulares, laje plana no resto
  const houseLike = n === 4 && ['house', 'detached', 'residential', 'yes', 'church', 'chapel'].includes(p.tipo);
  if (houseLike) {
    const P = [0, 1, 2, 3].map((k) => new THREE.Vector3(c[k * 2], top, c[k * 2 + 1]));
    const l01 = P[0].distanceTo(P[1]), l12 = P[1].distanceTo(P[2]);
    // cumeeira ao longo do lado mais comprido
    const [a, b, cc, d] = l01 >= l12 ? [P[0], P[1], P[2], P[3]] : [P[1], P[2], P[3], P[0]];
    const span = Math.min(l01, l12);
    const ridgeH = Math.min(4, span * 0.35);
    const m1 = a.clone().add(d).multiplyScalar(0.5).setY(top + ridgeH);
    const m2 = b.clone().add(cc).multiplyScalar(0.5).setY(top + ridgeH);
    const rb = chunks.get('telhado' + sfx, cx, cz);
    const face = (q0: THREE.Vector3, q1: THREE.Vector3, q2: THREE.Vector3, q3: THREE.Vector3) => {
      const nrm = new THREE.Vector3().subVectors(q1, q0).cross(new THREE.Vector3().subVectors(q3, q0)).normalize();
      if (nrm.y < 0) nrm.negate();
      const len = q0.distanceTo(q1);
      const i0 = rb.vertex(q0.x, q0.y, q0.z, nrm.x, nrm.y, nrm.z, 0, 0, roofCol);
      const i1 = rb.vertex(q1.x, q1.y, q1.z, nrm.x, nrm.y, nrm.z, len / 3, 0, roofCol);
      const i2 = rb.vertex(q2.x, q2.y, q2.z, nrm.x, nrm.y, nrm.z, len / 3, 1.2, roofCol);
      const i3 = rb.vertex(q3.x, q3.y, q3.z, nrm.x, nrm.y, nrm.z, 0, 1.2, roofCol);
      rb.idx.push(i0, i1, i2, i0, i2, i3, i0, i2, i1, i0, i3, i2); // duas faces
    };
    face(a, b, m2, m1);
    face(cc, d, m1, m2);
    // oitões (triângulos das pontas) com a cor da parede
    const tri = (q0: THREE.Vector3, q1: THREE.Vector3, q2: THREE.Vector3) => {
      const i0 = wb.vertex(q0.x, q0.y, q0.z, 0, 0, 1, 0, 0.9, wall);
      const i1 = wb.vertex(q1.x, q1.y, q1.z, 0, 0, 1, 0.1, 0.9, wall);
      const i2 = wb.vertex(q2.x, q2.y, q2.z, 0, 0, 1, 0.05, 0.95, wall);
      wb.idx.push(i0, i1, i2, i0, i2, i1);
    };
    tri(d, a, m1);
    tri(b, cc, m2);
  } else {
    const pts: THREE.Vector2[] = [];
    for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(c[k * 2], c[k * 2 + 1]));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const lb = chunks.get('laje' + sfx, cx, cz);
    const o = lb.pos.length / 3;
    for (const q of pts) lb.vertex(q.x, top, q.y, 0, 1, 0, 0, 0);
    for (const t of tris) lb.idx.push(o + t[0], o + t[1], o + t[2], o + t[0], o + t[2], o + t[1]);
  }

  // Colisão: envoltória convexa da base até o topo
  const hull = new Float32Array(n * 6);
  for (let k = 0; k < n; k++) {
    hull.set([c[k * 2], base, c[k * 2 + 1], c[k * 2], top, c[k * 2 + 1]], k * 6);
  }
  const desc = physics.rapier.ColliderDesc.convexHull(hull);
  if (desc) physics.world.createCollider(desc);
}

// ---------------------------------------------------------------- árvores
function plantTrees(
  city: CityData,
  grid: HeightGrid,
  group: THREE.Group,
  physics: Physics,
  semArvore: CityExclusions['circulos'] = [],
  kit: CityKit | null = null,
): number {
  const spots: THREE.Vector3[] = [];
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const density: Partial<Record<Area['tipo'], number>> = { mata: 1 / 70, parque: 1 / 260, praca: 1 / 200, cemiterio: 1 / 400 };
  const lagos = city.areas.filter((a) => a.tipo === 'agua');
  for (const a of city.areas) {
    const d = density[a.tipo];
    if (!d) continue;
    const b = bbox(a.contorno);
    const tries = Math.min(4000, Math.round((b.x1 - b.x0) * (b.z1 - b.z0) * d));
    for (let t = 0; t < tries; t++) {
      const x = b.x0 + rnd() * (b.x1 - b.x0), z = b.z0 + rnd() * (b.z1 - b.z0);
      if (semArvore.some((c) => Math.hypot(c.x - x, c.z - z) < c.r)) continue;
      if (lagos.some((l) => pointInPoly(x, z, l.contorno))) continue;
      if (pointInPoly(x, z, a.contorno)) spots.push(new THREE.Vector3(x, grid.sample(x, z), z));
    }
  }
  if (!spots.length) return 0;

  if (kit) {
    // Modelos do kit: araucárias e pinheiros na serra, árvores de copa redonda no resto
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const p of spots) {
      const sc = 0.8 + rnd() * 0.5;
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      m.compose(p.clone().setY(p.y - 0.1), q, new THREE.Vector3(sc, sc, sc));
      const r = rnd();
      const id: ArvoreId = r < 0.22 ? 'arvore_araucaria' : r < 0.4 ? 'arvore_pinheiro' : 'arvore_comum';
      kit.addTree(id, m.clone(), new THREE.Color().setHSL(0, 0, 0.85 + rnd() * 0.3));
      physics.world.createCollider(physics.rapier.ColliderDesc.cylinder(1.5, 0.25 * sc).setTranslation(p.x, p.y + 1.5, p.z));
    }
    return spots.length;
  }

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 3, 6).translate(0, 1.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.2, 1).translate(0, 4.4, 0);
  const pineGeo = new THREE.ConeGeometry(1.8, 6.5, 7).translate(0, 5.2, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 }), spots.length);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  const crowns = new THREE.InstancedMesh(crownGeo, leafMat, spots.length);
  const pines = new THREE.InstancedMesh(pineGeo, leafMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const col = new THREE.Color();
  let nCrown = 0, nPine = 0;
  spots.forEach((p, i) => {
    const sc = 0.8 + rnd() * 0.6;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    s.setScalar(sc);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    col.setHSL(0.25 + rnd() * 0.08, 0.45, 0.22 + rnd() * 0.1);
    // Araucárias e pinheiros são comuns na serra
    if (rnd() < 0.35) {
      pines.setMatrixAt(nPine, m);
      pines.setColorAt(nPine++, col);
    } else {
      crowns.setMatrixAt(nCrown, m);
      crowns.setColorAt(nCrown++, col);
    }
    physics.world.createCollider(physics.rapier.ColliderDesc.cylinder(1.5, 0.25 * sc).setTranslation(p.x, p.y + 1.5, p.z));
  });
  crowns.count = nCrown;
  pines.count = nPine;
  for (const im of [trunks, crowns, pines]) {
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return spots.length;
}
