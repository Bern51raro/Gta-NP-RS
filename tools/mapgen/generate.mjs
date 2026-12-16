#!/usr/bin/env node
// Gerador do mapa de Nova Petrópolis.
// Entrada: data/osm/nova-petropolis.osm (exportado do openstreetmap.org)
//          data/dem/relevo.json (gerado por fetch-dem.mjs)
//          game/src/world/mapArea.json (área e ponto zero)
// Saída:   game/public/map/cidade.json   (ruas, prédios, áreas, pontos de interesse)
//          game/public/map/terreno.bin   (alturas do terreno, Float32)
// Uso: node tools/mapgen/generate.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const area = JSON.parse(await readFile(join(root, 'game/src/world/mapArea.json'), 'utf8'));
const dem = JSON.parse(await readFile(join(root, 'data/dem/relevo.json'), 'utf8'));
const osmXml = await readFile(join(root, 'data/osm/nova-petropolis.osm'), 'utf8');

// ---------------------------------------------------------------- projeção
// Mesma fórmula de game/src/world/geo.ts: +X leste, +Z sul, origem na praça.
const R_EARTH = 6_371_008.8;
const DEG = Math.PI / 180;
const O = area.origem;
const cosLat = Math.cos(O.lat * DEG);
const toLocal = (lat, lon) => [(lon - O.lon) * DEG * R_EARTH * cosLat, -(lat - O.lat) * DEG * R_EARTH];

const L = area.limites;
const [minX, maxZ] = toLocal(L.sul, L.oeste);
const [maxX, minZ] = toLocal(L.norte, L.leste);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- RNG
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
const hash = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
};

// ---------------------------------------------------------------- OSM
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (n) => ['node', 'way', 'nd', 'tag', 'relation', 'member'].includes(n) });
const osm = parser.parse(osmXml).osm;
const tagsOf = (e) => Object.fromEntries((e.tag || []).map((t) => [t.k, t.v]));
const nodes = new Map();
for (const n of osm.node || []) {
  const [x, z] = toLocal(+n.lat, +n.lon);
  nodes.set(n.id, { x, z, tags: tagsOf(n) });
}
const ways = (osm.way || []).map((w) => ({
  id: w.id,
  tags: tagsOf(w),
  pts: (w.nd || []).map((r) => nodes.get(r.ref)).filter(Boolean),
}));
console.log(`OSM: ${nodes.size} nós, ${ways.length} vias/áreas`);

// ---------------------------------------------------------------- terreno
// 1) DEM 30 m -> suavizado (tira copas de árvores) -> grade de 8 m
const STEP = 8;
const nx = Math.floor((maxX - minX) / STEP) + 1;
const nz = Math.floor((maxZ - minZ) / STEP) + 1;

function demRaw(ix, iy) {
  ix = Math.max(0, Math.min(dem.largura - 1, ix));
  iy = Math.max(0, Math.min(dem.altura - 1, iy));
  return dem.alturas[iy * dem.largura + ix];
}
// Suavização gaussiana no próprio DEM (sigma = 1,2 pixel ~ 36 m)
const demSmooth = new Float32Array(dem.largura * dem.altura);
{
  const K = [];
  const sigma = 1.2;
  for (let d = -3; d <= 3; d++) K.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  const tmp = new Float32Array(demSmooth.length);
  for (let y = 0; y < dem.altura; y++)
    for (let x = 0; x < dem.largura; x++) {
      let s = 0, w = 0;
      for (let d = -3; d <= 3; d++) (s += demRaw(x + d, y) * K[d + 3]), (w += K[d + 3]);
      tmp[y * dem.largura + x] = s / w;
    }
  for (let y = 0; y < dem.altura; y++)
    for (let x = 0; x < dem.largura; x++) {
      let s = 0, w = 0;
      for (let d = -3; d <= 3; d++) {
        const yy = Math.max(0, Math.min(dem.altura - 1, y + d));
        s += tmp[yy * dem.largura + x] * K[d + 3];
        w += K[d + 3];
      }
      demSmooth[y * dem.largura + x] = s / w;
    }
}
function demAt(x, z) {
  const lat = O.lat - z / (R_EARTH * DEG);
  const lon = O.lon + x / (R_EARTH * DEG * cosLat);
  const fx = (lon - dem.lon0) / dem.dLon;
  const fy = (lat - dem.lat0) / dem.dLat;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const g = (ix, iy) => demSmooth[Math.max(0, Math.min(dem.altura - 1, iy)) * dem.largura + Math.max(0, Math.min(dem.largura - 1, ix))];
  return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
}

const ground = new Float32Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) ground[j * nx + i] = demAt(minX + i * STEP, minZ + j * STEP);
// A altura da praça vira o "zero" do jogo (números menores, mais precisão)
const baseHeight = Math.round(demAt(0, 0));
for (let k = 0; k < ground.length; k++) ground[k] -= baseHeight;

// 2) Superfície das ruas: o terreno bem mais suavizado (sigma ~ 24 m).
//    Como é um campo só, as ruas se encontram na mesma altura nos cruzamentos.
function blurGrid(src, radiusCells, sigma) {
  const K = [];
  for (let d = -radiusCells; d <= radiusCells; d++) K.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let s = 0, w = 0;
      for (let d = -radiusCells; d <= radiusCells; d++) {
        const ii = Math.max(0, Math.min(nx - 1, i + d));
        s += src[j * nx + ii] * K[d + radiusCells];
        w += K[d + radiusCells];
      }
      tmp[j * nx + i] = s / w;
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let s = 0, w = 0;
      for (let d = -radiusCells; d <= radiusCells; d++) {
        const jj = Math.max(0, Math.min(nz - 1, j + d));
        s += tmp[jj * nx + i] * K[d + radiusCells];
        w += K[d + radiusCells];
      }
      out[j * nx + i] = s / w;
    }
  return out;
}
const roadSurface = blurGrid(ground, 8, 3);
const sampleGrid = (grid, x, z) => {
  const fx = Math.max(0, Math.min(nx - 1.001, (x - minX) / STEP));
  const fz = Math.max(0, Math.min(nz - 1.001, (z - minZ) / STEP));
  const i = Math.floor(fx), j = Math.floor(fz);
  const tx = fx - i, tz = fz - j;
  const g = (a, b) => grid[b * nx + a];
  return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - tz) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * tz;
};

// ---------------------------------------------------------------- ruas
const ROAD_TYPES = {
  trunk: { largura: 11, calcada: 0 },
  primary: { largura: 10, calcada: 2 },
  primary_link: { largura: 6, calcada: 0 },
  secondary: { largura: 9, calcada: 2 },
  tertiary: { largura: 8, calcada: 2 },
  tertiary_link: { largura: 6, calcada: 0 },
  unclassified: { largura: 6.5, calcada: 1.5 },
  residential: { largura: 6.5, calcada: 1.8 },
  living_street: { largura: 5, calcada: 1.5 },
  service: { largura: 4, calcada: 0 },
  track: { largura: 3.5, calcada: 0, terra: true },
  pedestrian: { largura: 4, calcada: 0, pedestre: true },
  footway: { largura: 2, calcada: 0, pedestre: true },
  path: { largura: 1.6, calcada: 0, pedestre: true, terra: true },
  steps: { largura: 2, calcada: 0, pedestre: true },
};
const inside = (p, m = 0) => p.x >= minX - m && p.x <= maxX + m && p.z >= minZ - m && p.z <= maxZ + m;

const ruas = [];
for (const w of ways) {
  const t = w.tags;
  const spec = ROAD_TYPES[t.highway];
  if (!spec || w.pts.length < 2 || t.area === 'yes') continue;
  if (!w.pts.some((p) => inside(p))) continue;
  // Densifica a cada 4 m para a rua acompanhar o relevo
  const pts = [];
  for (let k = 0; k < w.pts.length - 1; k++) {
    const a = w.pts[k], b = w.pts[k + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 4));
    for (let s = 0; s < n; s++) {
      const u = s / n;
      pts.push([a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u]);
    }
  }
  const last = w.pts[w.pts.length - 1];
  pts.push([last.x, last.z]);
  let largura = spec.largura;
  if (t.lanes && !spec.pedestre) largura = Math.max(largura, +t.lanes * 3.3);
  if (t.width && !isNaN(+t.width)) largura = +t.width;
  ruas.push({
    id: w.id,
    tipo: t.highway,
    nome: t.name || undefined,
    largura,
    calcada: spec.calcada,
    maoUnica: t.oneway === 'yes' || t.junction === 'roundabout' || undefined,
    terra: spec.terra || (t.surface && /unpaved|dirt|gravel|ground|compacted/.test(t.surface)) || undefined,
    pedestre: spec.pedestre || undefined,
    ponte: t.bridge === 'yes' || undefined,
    pontos: pts.flatMap(([x, z]) => [r1(x), r1(z)]),
  });
}
console.log(`Ruas: ${ruas.length}`);

// Índice espacial dos segmentos de rua (células de 32 m)
const CELL = 32;
const segIndex = new Map();
const cellKey = (cx, cz) => cx * 100000 + cz;
for (const r of ruas) {
  const p = r.pontos;
  for (let k = 0; k < p.length - 2; k += 2) {
    const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
    const pad = r.largura / 2 + r.calcada + 12;
    const c0x = Math.floor((Math.min(ax, bx) - pad) / CELL), c1x = Math.floor((Math.max(ax, bx) + pad) / CELL);
    const c0z = Math.floor((Math.min(az, bz) - pad) / CELL), c1z = Math.floor((Math.max(az, bz) + pad) / CELL);
    for (let cx = c0x; cx <= c1x; cx++)
      for (let cz = c0z; cz <= c1z; cz++) {
        const key = cellKey(cx, cz);
        if (!segIndex.has(key)) segIndex.set(key, []);
        segIndex.get(key).push({ ax, az, bx, bz, r });
      }
  }
}
function distSeg(px, pz, s) {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / l2));
  return Math.hypot(px - (s.ax + dx * t), pz - (s.az + dz * t));
}
/** Menor folga até a borda de alguma rua (negativo = em cima da rua/calçada). */
function roadClearance(x, z, except = null, withSidewalk = true) {
  const list = segIndex.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  let best = Infinity;
  if (list)
    for (const s of list) {
      if (s.r === except) continue;
      best = Math.min(best, distSeg(x, z, s) - (s.r.largura / 2 + (withSidewalk ? s.r.calcada : 0)));
    }
  return best;
}

// Corta a calçada onde ela atravessaria outra rua (cruzamentos)
for (const r of ruas) {
  if (!r.calcada) continue;
  const p = r.pontos;
  const cortes = [[], []];
  for (let k = 0; k < p.length / 2 - 1; k++) {
    const ax = p[k * 2], az = p[k * 2 + 1], bx = p[k * 2 + 2], bz = p[k * 2 + 3];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const sx = -(bz - az) / len, sz = (bx - ax) / len;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    [-1, 1].forEach((side, si) => {
      const off = side * (r.largura / 2 + r.calcada / 2);
      const other = roadClearance(mx + sx * off, mz + sz * off, r, false);
      if (other < r.calcada / 2 + 1) cortes[si].push(k);
    });
  }
  if (cortes[0].length || cortes[1].length) r.semCalcada = cortes;
}

// 3) Aplaina o terreno em volta das ruas (mistura com a superfície das ruas)
for (let j = 0; j < nz; j++)
  for (let i = 0; i < nx; i++) {
    const x = minX + i * STEP, z = minZ + j * STEP;
    const c = roadClearance(x, z);
    if (c === Infinity || c > 14) continue;
    const w = c <= 2 ? 1 : 1 - (c - 2) / 12;
    const k = j * nx + i;
    ground[k] = ground[k] * (1 - w) + roadSurface[k] * w;
  }
// Altura de cada ponto das ruas: superfície suavizada (pontes ficam na reta entre as pontas)
for (const r of ruas) {
  const p = r.pontos;
  const ys = [];
  for (let k = 0; k < p.length; k += 2) ys.push(r2(sampleGrid(roadSurface, p[k], p[k + 1])));
  if (r.ponte) {
    const a = ys[0], b = ys[ys.length - 1];
    for (let k = 0; k < ys.length; k++) ys[k] = r2(a + ((b - a) * k) / Math.max(1, ys.length - 1));
  }
  r.alturas = ys;
}

// ---------------------------------------------------------------- áreas
const AREA_TYPES = {
  park: 'parque', garden: 'parque', playground: 'parque', pitch: 'quadra', sports_centre: 'quadra', track: 'quadra',
  grass: 'grama', meadow: 'grama', cemetery: 'cemiterio', water: 'agua', wood: 'mata', forest: 'mata',
  industrial: 'industrial', parking: 'estacionamento',
};
const areas = [];
for (const w of ways) {
  const t = w.tags;
  const key = t.leisure || t.landuse || t.natural || (t.amenity === 'parking' ? 'parking' : null);
  const tipo = key && AREA_TYPES[key];
  if (!tipo || w.pts.length < 4) continue;
  if (w.pts[0] !== w.pts[w.pts.length - 1]) continue;
  if (!w.pts.some((p) => inside(p))) continue;
  areas.push({ id: w.id, tipo, nome: t.name || undefined, contorno: w.pts.slice(0, -1).flatMap((p) => [r1(p.x), r1(p.z)]) });
}
// Praças com nome entram como parque mesmo se estiverem marcadas só como "place=square"
for (const w of ways) {
  if (w.tags.place === 'square' && w.pts.length > 3 && w.pts[0] === w.pts[w.pts.length - 1])
    areas.push({ id: w.id, tipo: 'praca', nome: w.tags.name, contorno: w.pts.slice(0, -1).flatMap((p) => [r1(p.x), r1(p.z)]) });
}
console.log(`Áreas: ${areas.length}`);

// Lagos: o DEM de 30 m não "vê" a água, então o lago ficaria inclinado e
// enterrado no morro. Escava uma bacia plana no nível da margem mais baixa
// e suaviza o barranco em volta.
for (const a of areas) {
  if (a.tipo !== 'agua') continue;
  const c = a.contorno;
  let nivel = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < c.length; k += 2) {
    nivel = Math.min(nivel, sampleGrid(ground, c[k], c[k + 1]));
    x0 = Math.min(x0, c[k]); x1 = Math.max(x1, c[k]); z0 = Math.min(z0, c[k + 1]); z1 = Math.max(z1, c[k + 1]);
  }
  const edgeDist = (x, z) => {
    let d = Infinity;
    for (let k = 0, j = c.length - 2; k < c.length; j = k, k += 2) d = Math.min(d, distSeg(x, z, { ax: c[j], az: c[j + 1], bx: c[k], bz: c[k + 1] }));
    return d;
  };
  const BANCO = 14;
  for (let j = 0; j < nz; j++) {
    const z = minZ + j * STEP;
    if (z < z0 - BANCO || z > z1 + BANCO) continue;
    for (let i = 0; i < nx; i++) {
      const x = minX + i * STEP;
      if (x < x0 - BANCO || x > x1 + BANCO) continue;
      const d = edgeDist(x, z);
      if (pointInPoly(x, z, c)) ground[j * nx + i] = nivel - Math.min(2, 0.6 + d * 0.15);
      else if (d < BANCO) ground[j * nx + i] = Math.min(ground[j * nx + i], nivel + 0.2 + d * 0.45);
    }
  }
  a.nivel = r2(nivel);
}
function pointInPoly(x, z, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], zi = poly[i + 1], xj = poly[j], zj = poly[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
const blockedArea = (x, z) => areas.some((a) => a.tipo !== 'industrial' && a.tipo !== 'grama' && pointInPoly(x, z, a.contorno));

// ---------------------------------------------------------------- prédios
const DEFAULT_HEIGHT = {
  house: 6, detached: 6, residential: 7, apartments: 13, commercial: 9, retail: 8, church: 16, chapel: 9, cathedral: 22,
  industrial: 8, warehouse: 8, school: 8, hospital: 12, hotel: 13, garage: 3.5, garages: 3.5, roof: 4, shed: 3.5, public: 10,
  civic: 10, government: 10, kiosk: 3, yes: 7,
};
const predios = [];
const occupied = new Map(); // ocupação em células de 8 m
const occKey = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
function markOccupied(contour) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < contour.length; k += 2) {
    x0 = Math.min(x0, contour[k]); x1 = Math.max(x1, contour[k]);
    z0 = Math.min(z0, contour[k + 1]); z1 = Math.max(z1, contour[k + 1]);
  }
  for (let x = x0; x <= x1 + 8; x += 8) for (let z = z0; z <= z1 + 8; z += 8) occupied.set(occKey(x, z), true);
}
function baseOf(contour) {
  let m = Infinity;
  for (let k = 0; k < contour.length; k += 2) m = Math.min(m, sampleGrid(ground, contour[k], contour[k + 1]));
  return r2(m - 0.4); // afunda um pouco para não flutuar na ladeira
}
function polyArea(c) {
  let a = 0;
  for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) a += (c[j] + c[i]) * (c[j + 1] - c[i + 1]);
  return a / 2;
}

for (const w of ways) {
  const t = w.tags;
  if (!t.building || w.pts.length < 4 || w.pts[0] !== w.pts[w.pts.length - 1]) continue;
  if (!w.pts.some((p) => inside(p))) continue;
  let contorno = w.pts.slice(0, -1).flatMap((p) => [r1(p.x), r1(p.z)]);
  if (polyArea(contorno) < 0) {
    // padroniza a ordem dos vértices (anti-horária vista de cima)
    const rev = [];
    for (let k = contorno.length - 2; k >= 0; k -= 2) rev.push(contorno[k], contorno[k + 1]);
    contorno = rev;
  }
  let altura = DEFAULT_HEIGHT[t.building] ?? 7;
  if (t['building:levels']) altura = +t['building:levels'] * 3.2 + 1;
  if (t.height && !isNaN(parseFloat(t.height))) altura = parseFloat(t.height);
  predios.push({
    id: w.id,
    tipo: t.building === 'yes' ? (t.amenity || t.shop ? 'commercial' : 'yes') : t.building,
    nome: t.name || undefined,
    altura: r1(altura),
    base: baseOf(contorno),
    contorno,
  });
  markOccupied(contorno);
}
const osmBuildings = predios.length;

// Prédios gerados ao longo das ruas onde o OSM não tem nada cadastrado.
const FILL = { residential: 0.9, tertiary: 0.9, secondary: 0.8, unclassified: 0.6, living_street: 0.9, primary: 0.45 };
const PALETTE_TYPES = ['house', 'house', 'house', 'residential', 'commercial', 'apartments'];
let generated = 0;
for (const r of ruas) {
  const prob = FILL[r.tipo];
  if (!prob) continue;
  const rand = rng(hash(r.id));
  const p = r.pontos;
  for (const side of [-1, 1]) {
    let acc = rand() * 10;
    for (let k = 0; k < p.length - 2; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      // normal para o lado escolhido
      const nxv = -dz * side, nzv = dx * side;
      acc += len;
      while (acc >= 15) {
        const dCenter = Math.hypot(ax, az);
        const central = dCenter < 650;
        acc -= (central ? 10 : 15) + rand() * 4;
        if (rand() > (central ? Math.max(prob, 0.95) : prob)) continue;
        const u = Math.max(0, Math.min(1, (len - Math.max(acc, 0)) / len));
        const cx0 = ax + dx * len * u, cz0 = az + dz * len * u;
        const wAlong = 8 + rand() * 6; // frente
        const depth = 8 + rand() * 7;
        const setback = r.largura / 2 + r.calcada + 1.5 + rand() * 3;
        const cx = cx0 + nxv * (setback + depth / 2), cz = cz0 + nzv * (setback + depth / 2);
        const pX = (s, t) => cx + dx * s + nxv * t, pZ = (s, t) => cz + dz * s + nzv * t;
        const hw = wAlong / 2, hd = depth / 2;
        const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
        const contour = corners.flatMap(([s, t]) => [r1(pX(s, t)), r1(pZ(s, t))]);
        if (!inside({ x: cx, z: cz }, -10)) continue;
        // Folga das ruas (todas, não só a própria), de outros prédios e de praças/parques/água
        let ok = true;
        for (let c = 0; c < contour.length && ok; c += 2) if (roadClearance(contour[c], contour[c + 1]) < 1) ok = false;
        if (ok && roadClearance(cx, cz) < 1) ok = false;
        if (!ok) continue;
        if (occupied.has(occKey(cx, cz)) || corners.some(([s, t]) => occupied.has(occKey(pX(s, t), pZ(s, t))))) continue;
        if (blockedArea(cx, cz)) continue;
        // Ladeira forte demais para um prédio: pula
        const hs = contour.filter((_, i) => i % 2 === 0).map((x, i) => sampleGrid(ground, x, contour[i * 2 + 1]));
        if (Math.max(...hs) - Math.min(...hs) > 6) continue;
        const tipo = central && rand() < 0.55 ? (rand() < 0.5 ? 'commercial' : 'apartments') : PALETTE_TYPES[Math.floor(rand() * PALETTE_TYPES.length)];
        const ordered = polyArea(contour) < 0 ? [contour[6], contour[7], contour[4], contour[5], contour[2], contour[3], contour[0], contour[1]] : contour;
        const levels = tipo === 'apartments' ? 3 + Math.floor(rand() * 3) : tipo === 'house' ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 2);
        predios.push({ id: `g${generated}`, tipo, gerado: true, altura: r1(levels * 3.1 + 0.6), base: baseOf(ordered), contorno: ordered });
        markOccupied(ordered);
        generated++;
      }
    }
  }
}
console.log(`Prédios: ${osmBuildings} do OSM + ${generated} gerados`);

// ---------------------------------------------------------------- pontos de interesse
const POI_TYPES = {
  bank: 'banco', fuel: 'posto', place_of_worship: 'igreja', townhall: 'prefeitura', police: 'policia', pharmacy: 'farmacia',
  restaurant: 'restaurante', cafe: 'cafe', fast_food: 'lanchonete', pub: 'bar', bar: 'bar', hospital: 'hospital',
  supermarket: 'mercado', convenience: 'conveniencia', bakery: 'padaria',
};
const pois = [];
const addPoi = (id, t, x, z, predio) => {
  const tipo = POI_TYPES[t.amenity] || POI_TYPES[t.shop] || (t.shop ? 'loja' : t.tourism ? 'turismo' : null);
  if (!tipo || !t.name) return;
  if (!inside({ x, z })) return;
  pois.push({ id, tipo, nome: t.name, x: r1(x), z: r1(z), y: r2(sampleGrid(ground, x, z)), predio });
};
for (const [id, n] of nodes) if (n.tags.amenity || n.tags.shop || n.tags.tourism) addPoi(id, n.tags, n.x, n.z);
for (const w of ways) {
  const t = w.tags;
  if (!(t.amenity || t.shop || t.tourism) || w.pts.length < 2) continue;
  const cx = w.pts.reduce((s, p) => s + p.x, 0) / w.pts.length;
  const cz = w.pts.reduce((s, p) => s + p.z, 0) / w.pts.length;
  addPoi(w.id, t, cx, cz, t.building ? w.id : undefined);
}
// Marcos da cidade (feitos à mão depois)
const MARCOS = ['Praça das Flores', 'Parque Aldeia do Imigrante', 'Labirinto Verde', 'Prefeitura Municipal de Nova Petrópolis', 'Igreja Luterana'];
const marcos = [];
for (const nome of MARCOS) {
  const w = ways.find((w) => w.tags.name === nome);
  const n = [...nodes.values()].find((n) => n.tags.name === nome);
  const pts = w ? w.pts : n ? [n] : null;
  if (!pts) {
    console.warn(`  marco não encontrado no OSM: ${nome}`);
    continue;
  }
  const x = pts.reduce((s, p) => s + p.x, 0) / pts.length, z = pts.reduce((s, p) => s + p.z, 0) / pts.length;
  marcos.push({ nome, x: r1(x), z: r1(z), y: r2(sampleGrid(ground, x, z)) });
}
console.log(`Pontos de interesse: ${pois.length} (${pois.filter((p) => p.tipo === 'banco').length} bancos, ${pois.filter((p) => p.tipo === 'posto').length} postos)`);
console.log(`Marcos: ${marcos.map((m) => `${m.nome} (${m.x}, ${m.z})`).join('; ')}`);

// ---------------------------------------------------------------- saída
const outDir = join(root, 'game/public/map');
await mkdir(outDir, { recursive: true });
const terreno = { minX: r2(minX), minZ: r2(minZ), passo: STEP, nx, nz, arquivo: 'terreno.bin' };
await writeFile(join(outDir, 'terreno.bin'), Buffer.from(ground.buffer));
const cidade = {
  versao: 1,
  geradoEm: new Date().toISOString().slice(0, 10),
  origem: O,
  altitudeZero: baseHeight,
  limites: { minX: r2(minX), maxX: r2(maxX), minZ: r2(minZ), maxZ: r2(maxZ) },
  terreno,
  ruas,
  areas,
  predios,
  pois,
  marcos,
  creditos: 'Dados do mapa © colaboradores do OpenStreetMap (ODbL). Relevo: Copernicus DEM GLO-30 © ESA.',
};
const json = JSON.stringify(cidade);
await writeFile(join(outDir, 'cidade.json'), json);
console.log(`Salvo: cidade.json (${(json.length / 1024).toFixed(0)} KB), terreno.bin ${nx}x${nz} (${((nx * nz * 4) / 1024).toFixed(0)} KB)`);
