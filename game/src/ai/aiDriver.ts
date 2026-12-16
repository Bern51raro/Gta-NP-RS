import * as THREE from 'three';
import type { RoadGraph } from './roadGraph';
import type { DriveInput } from '../vehicles/vehiclePhysics';
import type { Vehicle } from '../vehicles/vehicle';

/** Menor caminho (A*) entre dois nós do grafo; devolve a lista de arestas. */
export function findPath(g: RoadGraph, from: number, to: number, maxNodes = 4000): number[] | null {
  if (from === to) return [];
  const goal = g.nodes[to];
  const h = (n: number) => Math.hypot(g.nodes[n].x - goal.x, g.nodes[n].z - goal.z);
  const gScore = new Map<number, number>([[from, 0]]);
  const via = new Map<number, number>(); // nó -> aresta que chegou nele
  const open: { n: number; f: number }[] = [{ n: from, f: h(from) }];
  const closed = new Set<number>();
  while (open.length && closed.size < maxNodes) {
    // fila simples: o grafo é pequeno (alguns milhares de nós)
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const { n } = open.splice(bi, 1)[0];
    if (n === to) {
      const path: number[] = [];
      let cur = n;
      while (cur !== from) {
        const e = via.get(cur)!;
        path.push(e);
        cur = g.edges[e].de;
      }
      return path.reverse();
    }
    if (closed.has(n)) continue;
    closed.add(n);
    for (const e of g.nodes[n].saidas) {
      const edge = g.edges[e];
      const ng = gScore.get(n)! + edge.comprimento;
      if (ng < (gScore.get(edge.para) ?? Infinity)) {
        gScore.set(edge.para, ng);
        via.set(edge.para, e);
        open.push({ n: edge.para, f: ng + h(edge.para) });
      }
    }
  }
  return null;
}

/**
 * Motorista de IA para um carro com física (viatura): planeja o caminho pelas
 * ruas até o alvo e gera acelerador, freio e volante como um jogador faria.
 */
export class AIDriver {
  /** Pontos (x, y, z) do caminho atual */
  private pts: number[] = [];
  private idx = 0;
  private replan = 0;
  private preso = 0;
  private re = 0;
  /** Segundos sem sair do lugar (para desatolar longe da vista). */
  travado = 0;
  private alvoAnterior = new THREE.Vector3(Infinity, 0, Infinity);
  /** Velocidade máxima (m/s) */
  velocidade = 22;

  constructor(private readonly g: RoadGraph) {}

  private plan(from: THREE.Vector3, to: THREE.Vector3, yaw: number): void {
    this.pts = [];
    this.idx = 0;
    const a = this.g.nearest(from.x, from.z, 80, yaw);
    const b = this.g.nearest(to.x, to.z, 120);
    if (!a || !b) return;
    const ea = this.g.edges[a.edge], eb = this.g.edges[b.edge];
    // começa pelo fim da aresta em que o carro está e termina no começo da do alvo
    const path = findPath(this.g, ea.para, eb.de) ?? [];
    const push = (p: ArrayLike<number>, j: number) => this.pts.push(p[j], p[j + 1], p[j + 2]);
    // resto da aresta atual
    for (let j = 0; j < ea.acum.length; j++) if (ea.acum[j] > a.s) push(ea.pts, j * 3);
    for (const e of path) {
      const p = this.g.edges[e].pts;
      for (let j = 3; j < p.length; j += 3) push(p, j);
    }
    for (let j = 0; j < eb.acum.length; j++) if (eb.acum[j] <= b.s) push(eb.pts, j * 3);
    this.pts.push(to.x, to.y, to.z);
  }

  private get n(): number {
    return this.pts.length / 3;
  }

  /**
   * Um ponto do caminho uns metros à frente, para desatolar o carro
   * (devolve x, y, z e o yaw da rua), ou null sem caminho.
   */
  pontoAdiante(metros = 12): { x: number; y: number; z: number; yaw: number } | null {
    if (this.n < 2) return null;
    let i = this.idx;
    let acc = 0;
    while (i < this.n - 2 && acc < metros) {
      acc += Math.hypot(this.pts[(i + 1) * 3] - this.pts[i * 3], this.pts[(i + 1) * 3 + 2] - this.pts[i * 3 + 2]);
      i++;
    }
    const j = Math.min(i + 1, this.n - 1);
    const x = this.pts[i * 3], y = this.pts[i * 3 + 1], z = this.pts[i * 3 + 2];
    const dx = this.pts[j * 3] - x, dz = this.pts[j * 3 + 2] - z;
    this.travado = 0;
    this.re = 0;
    return { x, y, z, yaw: Math.atan2(dx, dz) };
  }

  /** Maior curva nos próximos `metros` do caminho (rad), para frear antes. */
  private curvaAdiante(yaw: number, metros: number): number {
    let pior = 0;
    let acc = 0;
    let px = NaN, pz = NaN;
    for (let i = this.idx; i < this.n - 1 && acc < metros; i++) {
      const x0 = this.pts[i * 3], z0 = this.pts[i * 3 + 2];
      const x1 = this.pts[(i + 1) * 3], z1 = this.pts[(i + 1) * 3 + 2];
      const seg = Math.hypot(x1 - x0, z1 - z0);
      if (seg < 0.5) continue;
      acc += seg;
      const a = Math.atan2(x1 - x0, z1 - z0);
      const ref = Number.isNaN(px) ? yaw : Math.atan2(px, pz);
      pior = Math.max(pior, Math.abs(Math.atan2(Math.sin(a - ref), Math.cos(a - ref))));
      px = x1 - x0;
      pz = z1 - z0;
    }
    return pior;
  }

  /**
   * Um passo. `alvo` é para onde ir; `pararA` é a distância em que o carro
   * deve parar (0 = bater mesmo, para fechar o carro do jogador).
   */
  drive(car: Vehicle, alvo: THREE.Vector3, dt: number, pararA: number): DriveInput {
    const pos = car.position;
    this.replan -= dt;
    if (this.replan <= 0 || alvo.distanceTo(this.alvoAnterior) > 25 || this.idx >= this.n) {
      this.plan(pos, alvo, car.yaw);
      this.alvoAnterior.copy(alvo);
      this.replan = 2;
    }
    const speed = car.physics.forwardSpeed;
    const distAlvo = Math.hypot(alvo.x - pos.x, alvo.z - pos.z);

    // ponto à frente no caminho (ou o próprio alvo quando perto)
    let tx = alvo.x, tz = alvo.z;
    if (distAlvo > 30 && this.pts.length) {
      // avança o índice até o ponto mais perto à frente
      while (this.idx < this.n - 1) {
        const x = this.pts[this.idx * 3], z = this.pts[this.idx * 3 + 2];
        if (Math.hypot(x - pos.x, z - pos.z) < 5 + Math.abs(speed) * 0.35) this.idx++;
        else break;
      }
      tx = this.pts[this.idx * 3];
      tz = this.pts[this.idx * 3 + 2];
    }
    const yaw = car.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = -fz, rz = fx; // direita
    const dx = tx - pos.x, dz = tz - pos.z;
    const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);

    // marcha à ré quando preso (bateu de frente em algo)
    if (this.re > 0) {
      this.re -= dt;
      return { acelerador: 0, freio: 1, direcao: -Math.sign(ang) || 1, freioDeMao: false };
    }

    let vAlvo = this.velocidade * (1 - Math.min(1, Math.abs(ang) / 1.2) * 0.7);
    // freia antes das esquinas: curva de 90° perto pede uns 7 m/s
    if (distAlvo > 30) {
      const curva = this.curvaAdiante(yaw, 8 + Math.abs(speed) * 1.6);
      vAlvo = Math.min(vAlvo, THREE.MathUtils.lerp(this.velocidade, 6.5, Math.min(1, curva / 1.4)));
    }
    if (pararA > 0) vAlvo = Math.min(vAlvo, Math.max(0, (distAlvo - pararA) * 0.8));
    const acelerador = speed < vAlvo ? 1 : 0;
    const freio = speed > vAlvo + 2.5 ? 1 : 0;
    // alvo atrás e perto: ré manobrando
    if (Math.abs(ang) > 2.2 && distAlvo < 25 && pararA > 0) return { acelerador: 0, freio: 1, direcao: -Math.sign(ang), freioDeMao: false };

    if (Math.abs(speed) < 1.5 && distAlvo > Math.max(pararA, 6) + 4) this.travado += dt;
    else this.travado = Math.max(0, this.travado - dt * 2);
    if (acelerador && Math.abs(speed) < 1) {
      this.preso += dt;
      if (this.preso > 1.6) {
        this.preso = 0;
        this.re = 1.3;
      }
    } else this.preso = 0;

    const direcao = THREE.MathUtils.clamp(ang * 2.2, -1, 1);
    return { acelerador, freio, direcao, freioDeMao: Math.abs(ang) > 1.1 && speed > 12 };
  }
}
