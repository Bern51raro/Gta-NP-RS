import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import { loadGLTF } from '../core/assets';
import type { CityData, Predio } from './cityData';
import { HeightGrid } from './heightGrid';

/**
 * Marcos da cidade feitos à mão no Blender (tools/blender/np_marcos.py).
 * Cada modelo entra no lugar do prédio do OpenStreetMap correspondente,
 * alinhado à planta do prédio e com a frente virada para a rua mais próxima.
 */

interface ModelInfo {
  arquivo: string;
  /** Eixo mais comprido do modelo: 'x' ou 'z' (a frente é sempre +Z). */
  eixoLongo: 'x' | 'z';
}

const MODELOS = {
  igreja: { arquivo: 'models/marcos/igreja.glb', eixoLongo: 'z' },
  prefeitura: { arquivo: 'models/marcos/prefeitura.glb', eixoLongo: 'x' },
  labirinto: { arquivo: 'models/marcos/labirinto.glb', eixoLongo: 'x' },
  enxaimelA: { arquivo: 'models/marcos/enxaimel_a.glb', eixoLongo: 'z' },
  enxaimelB: { arquivo: 'models/marcos/enxaimel_b.glb', eixoLongo: 'z' },
  oficina: { arquivo: 'models/marcos/oficina.glb', eixoLongo: 'z' },
  esconderijo: { arquivo: 'models/marcos/esconderijo.glb', eixoLongo: 'x' },
} satisfies Record<string, ModelInfo>;

export interface LandmarkPlacement {
  nome: string;
  modelo: keyof typeof MODELOS;
  x: number;
  z: number;
  yaw: number;
  /** Tamanho desejado da planta (m): comprimento no eixo longo e largura. */
  comprimento?: number;
  largura?: number;
  /** Para não esticar demais modelos que não combinam com a planta. */
  escalaMin?: number;
  escalaMax?: number;
  /** 'max': o piso do modelo fica na altura do ponto mais alto do terreno (para carros entrarem) */
  base?: 'min' | 'max';
}

export interface LandmarkPlan {
  placements: LandmarkPlacement[];
  /** Prédios genéricos que somem para dar lugar aos marcos. */
  excluirPredios: Set<string>;
  /** Círculos sem árvores nem prédios gerados (x, z, raio). */
  excluirCirculos: { x: number; z: number; r: number }[];
  /** Prédios comuns que viram loja de armas (a porta fica na calçada em frente) */
  armarias: { nome: string; x: number; z: number }[];
}

// ---------------------------------------------------------------- geometria da planta
function centroid(c: number[]) {
  let x = 0, z = 0;
  for (let k = 0; k < c.length; k += 2) (x += c[k]), (z += c[k + 1]);
  const n = c.length / 2;
  return { x: x / n, z: z / n };
}

function polyArea(c: number[]) {
  let a = 0;
  for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) a += c[j] * c[i + 1] - c[i] * c[j + 1];
  return Math.abs(a / 2);
}

function pointInPoly(x: number, z: number, p: number[]): boolean {
  let ins = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

function edgeDistance(x: number, z: number, c: number[]): number {
  let d = Infinity;
  for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) {
    const ax = c[j], az = c[j + 1], dx = c[i] - ax, dz = c[i + 1] - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9), 0, 1);
    d = Math.min(d, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return d;
}

/** Retângulo orientado pela aresta mais longa da planta. */
function orientedBox(c: number[]) {
  let best = 0, ang = 0;
  const n = c.length / 2;
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    const dx = c[k2 * 2] - c[k * 2], dz = c[k2 * 2 + 1] - c[k * 2 + 1];
    const l = Math.hypot(dx, dz);
    if (l > best) (best = l), (ang = Math.atan2(dz, dx));
  }
  const ux = Math.cos(ang), uz = Math.sin(ang);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let k = 0; k < c.length; k += 2) {
    const a = c[k] * ux + c[k + 1] * uz, b = -c[k] * uz + c[k + 1] * ux;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  let along = a1 - a0, across = b1 - b0;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  const cx = ca * ux - cb * uz, cz = ca * uz + cb * ux;
  // eixo longo de verdade
  let dirX = ux, dirZ = uz;
  if (across > along) {
    [along, across] = [across, along];
    [dirX, dirZ] = [-uz, ux];
  }
  return { cx, cz, along, across, dirX, dirZ };
}

function nearestRoadPoint(city: CityData, x: number, z: number) {
  let best = { x, z: z + 1, d: Infinity };
  for (const r of city.ruas) {
    if (r.pedestre) continue;
    const p = r.pontos;
    for (let k = 0; k < p.length; k += 2) {
      const d = Math.hypot(p[k] - x, p[k + 1] - z);
      if (d < best.d) best = { x: p[k], z: p[k + 1], d };
    }
  }
  return best;
}

/**
 * Ângulo (yaw) que deixa o eixo longo do modelo alinhado com a planta
 * e a frente (+Z do modelo) virada para a rua.
 */
function faceRoadYaw(city: CityData, box: ReturnType<typeof orientedBox>, eixoLongo: 'x' | 'z'): number {
  const road = nearestRoadPoint(city, box.cx, box.cz);
  const toRoad = new THREE.Vector2(road.x - box.cx, road.z - box.cz).normalize();
  let best = 0, bestScore = -Infinity;
  for (let k = 0; k < 4; k++) {
    const yaw = Math.atan2(box.dirX, box.dirZ) + (k * Math.PI) / 2;
    // eixo longo do modelo no mundo
    const lx = eixoLongo === 'z' ? Math.sin(yaw) : Math.cos(yaw);
    const lz = eixoLongo === 'z' ? Math.cos(yaw) : -Math.sin(yaw);
    if (Math.abs(lx * box.dirX + lz * box.dirZ) < 0.7) continue;
    const score = Math.sin(yaw) * toRoad.x + Math.cos(yaw) * toRoad.y; // frente = (sin, cos)
    if (score > bestScore) (bestScore = score), (best = yaw);
  }
  return best;
}

function findBuilding(city: CityData, x: number, z: number, maxDist = 45): Predio | null {
  let best: Predio | null = null, bestD = maxDist;
  for (const p of city.predios) {
    if (p.gerado) continue;
    if (pointInPoly(x, z, p.contorno)) return p;
    const c = centroid(p.contorno);
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < bestD) (bestD = d), (best = p);
  }
  return best;
}

// ---------------------------------------------------------------- plano
export function planLandmarks(city: CityData, heights?: Float32Array): LandmarkPlan {
  const plan: LandmarkPlan = { placements: [], excluirPredios: new Set(), excluirCirculos: [], armarias: [] };
  const marco = (nome: string) => city.marcos.find((m) => m.nome === nome);

  const replaceBuilding = (nome: string, modelo: keyof typeof MODELOS, x: number, z: number, escalaMin = 0.7, escalaMax = 1.3) => {
    const b = findBuilding(city, x, z);
    if (!b) return;
    const box = orientedBox(b.contorno);
    plan.excluirPredios.add(b.id);
    // tira também prédios gerados que encostariam no marco
    const r = Math.max(box.along, box.across) / 2 + 4;
    for (const p of city.predios) {
      const c = centroid(p.contorno);
      if (p.gerado && Math.hypot(c.x - box.cx, c.z - box.cz) < r + 6) plan.excluirPredios.add(p.id);
    }
    plan.placements.push({
      nome, modelo, x: box.cx, z: box.cz, yaw: faceRoadYaw(city, box, MODELOS[modelo].eixoLongo),
      comprimento: box.along, largura: box.across, escalaMin, escalaMax,
    });
  };

  const igreja = marco('Igreja Luterana');
  if (igreja) replaceBuilding('Igreja Luterana', 'igreja', igreja.x, igreja.z, 0.8, 1.3);
  const pref = marco('Prefeitura Municipal de Nova Petrópolis');
  if (pref) replaceBuilding('Prefeitura', 'prefeitura', pref.x, pref.z, 0.75, 1.3);

  const lab = marco('Labirinto Verde');
  if (lab) {
    plan.placements.push({ nome: 'Labirinto Verde', modelo: 'labirinto', x: lab.x, z: lab.z, yaw: 0 });
    plan.excluirCirculos.push({ x: lab.x, z: lab.z, r: 16 });
  }

  // Aldeia do Imigrante: casas enxaimel no lugar das construções pequenas do parque
  const aldeia = city.areas.find((a) => a.nome === 'Parque Aldeia do Imigrante');
  if (aldeia) {
    const agua = city.areas.filter((a) => a.tipo === 'agua');
    let n = 0;
    for (const p of city.predios) {
      if (p.gerado) continue;
      const c = centroid(p.contorno);
      if (!pointInPoly(c.x, c.z, aldeia.contorno)) continue;
      const area = polyArea(p.contorno);
      if (area > 260) continue;
      const box = orientedBox(p.contorno);
      const modelo = area < 90 ? 'enxaimelA' : 'enxaimelB';
      plan.excluirPredios.add(p.id);
      plan.placements.push({
        nome: `Casa enxaimel ${++n}`, modelo, x: box.cx, z: box.cz, yaw: faceRoadYaw(city, box, 'z'),
        comprimento: box.along, largura: box.across, escalaMin: 0.75, escalaMax: 1.25,
      });
    }
    // Se o OSM tiver poucas, completa até 5 casas em lugares livres do parque
    const taken = plan.placements.map((p) => ({ x: p.x, z: p.z }));
    for (const p of city.predios) taken.push(centroid(p.contorno));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const c = aldeia.contorno;
    for (let k = 0; k < c.length; k += 2) (x0 = Math.min(x0, c[k])), (x1 = Math.max(x1, c[k])), (z0 = Math.min(z0, c[k + 1])), (z1 = Math.max(z1, c[k + 1]));
    // candidatos em grade, do mais perto ao mais longe da entrada da Aldeia
    const centro = marco('Parque Aldeia do Imigrante') ?? centroid(c);
    const cands: { x: number; z: number; d: number }[] = [];
    for (let z = z0 + 12; z < z1 - 12; z += 9)
      for (let x = x0 + 12; x < x1 - 12; x += 9) cands.push({ x, z, d: Math.hypot(x - centro.x, z - centro.z) });
    cands.sort((a, b) => a.d - b.d);
    for (const { x, z } of cands) {
      if (n >= 5) break;
      if (!pointInPoly(x, z, c)) continue;
      if (agua.some((a) => pointInPoly(x, z, a.contorno))) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < 20)) continue;
      if (nearestRoadPoint(city, x, z).d < 12) continue;
      // perto da água também não (margem do lago)
      if (agua.some((a) => edgeDistance(x, z, a.contorno) < 22)) continue;
      const yaw = faceRoadYaw(city, { cx: x, cz: z, along: 10, across: 8, dirX: 0, dirZ: 1 }, 'z');
      plan.placements.push({ nome: `Casa enxaimel ${++n}`, modelo: n % 2 ? 'enxaimelA' : 'enxaimelB', x, z, yaw });
      taken.push({ x, z });
    }
  }
  // Praça das Flores: o miolo fica livre para o coreto e os canteiros (decorations.ts)
  const praca = marco('Praça das Flores');
  if (praca) plan.excluirCirculos.push({ x: praca.x, z: praca.z, r: 24 });
  // nada de árvore atravessando as casas
  for (const p of plan.placements) if (p.modelo.startsWith('enxaimel')) plan.excluirCirculos.push({ x: p.x, z: p.z, r: 9 });

  // Oficina, esconderijo e lojas de armas em prédios reais, perto da praça
  if (heights && praca) {
    const grid = new HeightGrid(city.terreno, heights);
    const usados = new Set<string>(plan.excluirPredios);
    const ocupar = (b: Predio, box: ReturnType<typeof orientedBox>) => {
      usados.add(b.id);
      for (const p of city.predios) {
        if (usados.has(p.id)) continue;
        const c = centroid(p.contorno);
        if (Math.hypot(c.x - box.cx, c.z - box.cz) < 30) usados.add(p.id);
      }
    };
    const oficina = escolherLote(city, grid, usados, praca, { dAlvo: 230, dMax: 650, areaMin: 70, areaMax: 320, ruas: ['primary', 'secondary', 'tertiary', 'unclassified', 'residential'], plano: 0.7 });
    if (oficina) {
      const { b, box } = oficina;
      plan.excluirPredios.add(b.id);
      ocupar(b, box);
      for (const p of city.predios) {
        const c = centroid(p.contorno);
        if (p.gerado && Math.hypot(c.x - box.cx, c.z - box.cz) < 16) plan.excluirPredios.add(p.id);
      }
      plan.placements.push({ nome: 'Oficina', modelo: 'oficina', x: box.cx, z: box.cz, yaw: faceRoadYaw(city, box, 'z'), base: 'max' });
      plan.excluirCirculos.push({ x: box.cx, z: box.cz, r: 14 });
    }
    const esc = escolherLote(city, grid, usados, praca, { dAlvo: 380, dMax: 800, areaMin: 60, areaMax: 260, ruas: ['residential', 'unclassified', 'living_street'], plano: 0.9 });
    if (esc) {
      const { b, box } = esc;
      plan.excluirPredios.add(b.id);
      ocupar(b, box);
      for (const p of city.predios) {
        const c = centroid(p.contorno);
        if (p.gerado && Math.hypot(c.x - box.cx, c.z - box.cz) < 14) plan.excluirPredios.add(p.id);
      }
      plan.placements.push({ nome: 'Esconderijo', modelo: 'esconderijo', x: box.cx, z: box.cz, yaw: faceRoadYaw(city, box, 'x'), base: 'max' });
      plan.excluirCirculos.push({ x: box.cx, z: box.cz, r: 12 });
    }
    for (const [i, dAlvo] of [140, 520].entries()) {
      const a = escolherLote(city, grid, usados, praca, { dAlvo, dMax: dAlvo + 400, areaMin: 90, areaMax: 700, ruas: ['primary', 'secondary', 'tertiary', 'residential', 'unclassified'], plano: 99 });
      if (!a) continue;
      ocupar(a.b, a.box);
      plan.armarias.push({ nome: i === 0 ? 'Armas Serra Gaúcha' : 'Caça e Tiro Pinhal', x: a.box.cx, z: a.box.cz });
    }
  }
  return plan;
}

/**
 * Procura um prédio do OSM bom para virar oficina, esconderijo ou loja: perto
 * de uma rua de carro, num terreno quase plano e a uma distância da praça.
 */
function escolherLote(
  city: CityData,
  grid: HeightGrid,
  usados: Set<string>,
  centro: { x: number; z: number },
  o: { dAlvo: number; dMax: number; areaMin: number; areaMax: number; ruas: string[]; plano: number },
): { b: Predio; box: ReturnType<typeof orientedBox> } | null {
  const cands: { b: Predio; c: { x: number; z: number }; d: number }[] = [];
  for (const b of city.predios) {
    if (b.gerado || usados.has(b.id)) continue;
    const c = centroid(b.contorno);
    const d = Math.hypot(c.x - centro.x, c.z - centro.z);
    if (d > o.dMax || d < 60) continue;
    const area = polyArea(b.contorno);
    if (area < o.areaMin || area > o.areaMax) continue;
    cands.push({ b, c, d });
  }
  cands.sort((a, b) => Math.abs(a.d - o.dAlvo) - Math.abs(b.d - o.dAlvo));
  for (const { b } of cands.slice(0, 400)) {
    const box = orientedBox(b.contorno);
    // rua do tipo certo, perto da frente
    let melhor = Infinity, tipo = '';
    for (const r of city.ruas) {
      if (r.pedestre || r.ponte) continue;
      const p = r.pontos;
      if (Math.abs(p[0] - box.cx) > 900 && Math.abs(p[p.length - 2] - box.cx) > 900) continue;
      for (let k = 0; k < p.length; k += 2) {
        const d = Math.hypot(p[k] - box.cx, p[k + 1] - box.cz) - r.largura / 2;
        if (d < melhor) (melhor = d), (tipo = r.tipo);
      }
    }
    const meio = Math.min(box.along, box.across) / 2;
    if (!o.ruas.includes(tipo) || melhor < meio + 2 || melhor > meio + 14) continue;
    // terreno quase plano embaixo
    let lo = Infinity, hi = -Infinity;
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const x = box.cx + (box.dirX * u * box.along) / 2 - (box.dirZ * v * box.across) / 2;
      const z = box.cz + (box.dirZ * u * box.along) / 2 + (box.dirX * v * box.across) / 2;
      const h = grid.sample(x, z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if (hi - lo > o.plano) continue;
    return { b, box };
  }
  return null;
}

// ---------------------------------------------------------------- montagem
export async function placeLandmarks(plan: LandmarkPlan, grid: HeightGrid, physics: Physics, group: THREE.Group): Promise<Map<string, THREE.Object3D>> {
  const R = physics.rapier;
  const colocados = new Map<string, THREE.Object3D>();
  for (const pl of plan.placements) {
    const info = MODELOS[pl.modelo];
    const gltf = await loadGLTF(info.arquivo);
    const model = gltf.scene.clone(true);

    // Escala: a planta do modelo cabe na planta do prédio do OSM
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const mLong = info.eixoLongo === 'z' ? size.z : size.x;
    const mWide = info.eixoLongo === 'z' ? size.x : size.z;
    let s = 1;
    if (pl.comprimento && pl.largura) s = Math.min(pl.comprimento / mLong, pl.largura / mWide) * 1.05;
    s = THREE.MathUtils.clamp(s, pl.escalaMin ?? 1, pl.escalaMax ?? 1);

    // Altura: o ponto mais baixo do terreno sob o modelo
    const half = (Math.max(size.x, size.z) * s) / 2;
    let y = pl.base === 'max' ? -Infinity : Infinity;
    for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const h = grid.sample(pl.x + dx * half * 0.7, pl.z + dz * half * 0.7);
      y = pl.base === 'max' ? Math.max(y, h) : Math.min(y, h);
    }

    model.scale.setScalar(s);
    model.rotation.y = pl.yaw;
    model.position.set(pl.x, y - (pl.base === 'max' ? 0.3 : 0.25), pl.z);
    colocados.set(pl.nome, model);
    model.name = pl.nome;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    group.add(model);

    // Colisão com a forma exata do modelo (trimesh)
    model.updateMatrixWorld(true);
    const pos: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      const p = g.getAttribute('position');
      const base = pos.length / 3;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        pos.push(v.x, v.y, v.z);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
      else for (let i = 0; i < p.count; i++) idx.push(base + i);
    });
    if (idx.length) physics.world.createCollider(R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx)));
  }
  return colocados;
}
