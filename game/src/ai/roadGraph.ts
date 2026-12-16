import type { CityData, Rua } from '../world/cityData';

/**
 * Grafo de ruas para o tráfego e os pedestres.
 *
 * Os pontos de cada rua vêm do OSM, então dois trechos que se cruzam
 * compartilham exatamente o mesmo ponto. Cada ponto usado por mais de uma
 * rua (ou ponta de rua) vira um nó; o caminho entre dois nós vira uma aresta
 * com sentido. Ruas de mão dupla têm uma aresta para cada lado.
 */
export interface GraphNode {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Arestas que saem deste nó. */
  saidas: number[];
}

export interface GraphEdge {
  id: number;
  de: number;
  para: number;
  /** x, y, z de cada ponto, do nó "de" ao nó "para". */
  pts: Float32Array;
  /** Distância acumulada até cada ponto (m). */
  acum: Float32Array;
  comprimento: number;
  rua: Rua;
  /** Aresta do sentido contrário, ou -1 em mão única. */
  contraria: number;
}

export interface EdgeSample {
  x: number;
  y: number;
  z: number;
  /** Direção da rua (unitária) no ponto. */
  dx: number;
  dz: number;
}

export interface GraphOptions {
  /** Quais ruas entram no grafo. */
  incluir: (r: Rua) => boolean;
  /** Respeitar mão única (carros) ou não (pedestres). */
  maoUnica: boolean;
}

const key = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
const CELL = 32;

export class RoadGraph {
  readonly nodes: GraphNode[] = [];
  readonly edges: GraphEdge[] = [];
  /** Índice espacial: célula -> arestas que passam por ela. */
  private readonly grid = new Map<string, number[]>();

  static fromCity(city: CityData, opt: GraphOptions): RoadGraph {
    const g = new RoadGraph();
    const ruas = city.ruas.filter(opt.incluir);

    // 1) quantas vezes cada ponto aparece (em ruas diferentes ou na mesma)
    const uso = new Map<string, number>();
    for (const r of ruas) {
      const p = r.pontos;
      for (let k = 0; k < p.length; k += 2) {
        const kk = key(p[k], p[k + 1]);
        uso.set(kk, (uso.get(kk) ?? 0) + 1);
      }
    }
    const nodeAt = new Map<string, number>();
    const getNode = (x: number, y: number, z: number) => {
      const kk = key(x, z);
      let id = nodeAt.get(kk);
      if (id === undefined) {
        id = g.nodes.length;
        g.nodes.push({ id, x, y, z, saidas: [] });
        nodeAt.set(kk, id);
      }
      return id;
    };

    // 2) corta cada rua nos nós
    for (const r of ruas) {
      const p = r.pontos;
      const n = p.length / 2;
      if (n < 2) continue;
      let start = 0;
      for (let k = 1; k < n; k++) {
        const isNode = k === n - 1 || (uso.get(key(p[k * 2], p[k * 2 + 1])) ?? 0) > 1;
        if (!isNode) continue;
        const a = getNode(p[start * 2], r.alturas[start], p[start * 2 + 1]);
        const b = getNode(p[k * 2], r.alturas[k], p[k * 2 + 1]);
        const idx: number[] = [];
        for (let i = start; i <= k; i++) idx.push(i);
        const ida = g.addEdge(a, b, r, idx);
        if (!opt.maoUnica || !r.maoUnica) {
          const volta = g.addEdge(b, a, r, [...idx].reverse());
          g.edges[ida].contraria = volta;
          g.edges[volta].contraria = ida;
        }
        start = k;
      }
    }
    return g;
  }

  private addEdge(de: number, para: number, rua: Rua, idx: number[]): number {
    const id = this.edges.length;
    const pts = new Float32Array(idx.length * 3);
    const acum = new Float32Array(idx.length);
    const p = rua.pontos;
    idx.forEach((i, j) => {
      pts[j * 3] = p[i * 2];
      pts[j * 3 + 1] = rua.alturas[i];
      pts[j * 3 + 2] = p[i * 2 + 1];
      if (j > 0) acum[j] = acum[j - 1] + Math.hypot(pts[j * 3] - pts[j * 3 - 3], pts[j * 3 + 2] - pts[j * 3 - 1]);
    });
    this.edges.push({ id, de, para, pts, acum, comprimento: acum[idx.length - 1], rua, contraria: -1 });
    this.nodes[de].saidas.push(id);
    // índice espacial
    const cells = new Set<string>();
    for (let j = 0; j < idx.length; j++) cells.add(`${Math.floor(pts[j * 3] / CELL)},${Math.floor(pts[j * 3 + 2] / CELL)}`);
    for (const c of cells) {
      let list = this.grid.get(c);
      if (!list) this.grid.set(c, (list = []));
      list.push(id);
    }
    return id;
  }

  /** Ponto e direção a s metros do começo da aresta (s é limitado à aresta). */
  sample(edgeId: number, s: number, out: EdgeSample): EdgeSample {
    const e = this.edges[edgeId];
    const a = e.acum;
    const n = a.length;
    if (s <= 0) s = 0;
    if (s >= e.comprimento) s = e.comprimento;
    // busca binária do segmento
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid] <= s) lo = mid;
      else hi = mid;
    }
    const segLen = a[hi] - a[lo] || 1e-6;
    const t = (s - a[lo]) / segLen;
    const p = e.pts;
    const x0 = p[lo * 3], y0 = p[lo * 3 + 1], z0 = p[lo * 3 + 2];
    const x1 = p[hi * 3], y1 = p[hi * 3 + 1], z1 = p[hi * 3 + 2];
    out.x = x0 + (x1 - x0) * t;
    out.y = y0 + (y1 - y0) * t;
    out.z = z0 + (z1 - z0) * t;
    const dx = x1 - x0, dz = z1 - z0;
    const l = Math.hypot(dx, dz) || 1;
    out.dx = dx / l;
    out.dz = dz / l;
    return out;
  }

  /** Arestas com algum ponto num raio (aproximado pelas células). */
  edgesNear(x: number, z: number, r: number): number[] {
    const out = new Set<number>();
    const c0x = Math.floor((x - r) / CELL), c1x = Math.floor((x + r) / CELL);
    const c0z = Math.floor((z - r) / CELL), c1z = Math.floor((z + r) / CELL);
    for (let cx = c0x; cx <= c1x; cx++)
      for (let cz = c0z; cz <= c1z; cz++) for (const e of this.grid.get(`${cx},${cz}`) ?? []) out.add(e);
    return [...out];
  }

  /**
   * Aresta e posição mais próximas de um ponto. Com `yaw`, prefere a aresta
   * que segue no mesmo sentido (ruas de mão dupla têm uma aresta para cada lado).
   */
  nearest(x: number, z: number, r = 40, yaw?: number): { edge: number; s: number; d: number } | null {
    const hx = yaw === undefined ? 0 : Math.sin(yaw), hz = yaw === undefined ? 0 : Math.cos(yaw);
    let bestScore = Infinity;
    let best: { edge: number; s: number; d: number } | null = null;
    for (const id of this.edgesNear(x, z, r)) {
      const e = this.edges[id];
      const p = e.pts;
      for (let j = 0; j < e.acum.length - 1; j++) {
        const ax = p[j * 3], az = p[j * 3 + 2], bx = p[j * 3 + 3], bz = p[j * 3 + 5];
        const dx = bx - ax, dz = bz - az;
        const l2 = dx * dx + dz * dz || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        const contra = (dx * hx + dz * hz) / Math.sqrt(l2) < -0.2 ? 12 : 0;
        if (d + contra < bestScore) {
          bestScore = d + contra;
          best = { edge: id, s: e.acum[j] + t * Math.sqrt(l2), d };
        }
      }
    }
    return best;
  }

  /**
   * Próxima aresta ao chegar no fim de `edgeId`: evita dar meia-volta e
   * prefere seguir reto. `rnd` em [0, 1). Devolve -1 se não houver saída.
   */
  nextEdge(edgeId: number, rnd: number): number {
    const e = this.edges[edgeId];
    const saidas = this.nodes[e.para].saidas.filter((s) => s !== e.contraria);
    if (!saidas.length) return e.contraria; // rua sem saída: volta
    const n = e.pts.length / 3;
    const inX = e.pts[(n - 1) * 3] - e.pts[(n - 2) * 3];
    const inZ = e.pts[(n - 1) * 3 + 2] - e.pts[(n - 2) * 3 + 2];
    const inL = Math.hypot(inX, inZ) || 1;
    // peso maior para quem segue reto
    const pesos = saidas.map((s) => {
      const o = this.edges[s].pts;
      const ox = o[3] - o[0], oz = o[5] - o[2];
      const cos = (ox * inX + oz * inZ) / ((Math.hypot(ox, oz) || 1) * inL);
      return 1 + Math.max(0, cos) * 2;
    });
    let total = pesos.reduce((a, b) => a + b, 0) * rnd;
    for (let i = 0; i < saidas.length; i++) if ((total -= pesos[i]) < 0) return saidas[i];
    return saidas[saidas.length - 1];
  }

  /** Quanto a direção muda (rad) na passagem de uma aresta para a outra. */
  turnAngle(from: number, to: number): number {
    const a = this.edges[from].pts, b = this.edges[to].pts;
    const n = a.length / 3;
    const ax = a[(n - 1) * 3] - a[(n - 2) * 3], az = a[(n - 1) * 3 + 2] - a[(n - 2) * 3 + 2];
    const bx = b[3] - b[0], bz = b[5] - b[2];
    return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
  }
}

/** Ruas onde passam carros de trânsito. */
export const ruaDeCarro = (r: Rua) => !r.pedestre && !r.terra && r.largura >= 5 && !['service', 'track', 'steps', 'path', 'footway'].includes(r.tipo);

/** Ruas com calçada ou só de pedestres. */
export const ruaDePedestre = (r: Rua) => r.pedestre || r.calcada > 0;
