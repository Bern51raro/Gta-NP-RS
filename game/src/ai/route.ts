import type { EdgeSample, RoadGraph } from './roadGraph';

/**
 * Caminho de um agente (carro ou pedestre) pelo grafo: a aresta atual,
 * a anterior e a próxima já escolhida. Isso permite olhar um pouco para
 * trás e para frente e fazer as curvas sem trancos.
 */
export class Route {
  prev = -1;
  next: number;
  private readonly tmpA: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
  private readonly tmpB: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };

  constructor(
    readonly g: RoadGraph,
    public edge: number,
    public s: number,
    private readonly rnd: () => number,
  ) {
    this.next = g.nextEdge(edge, rnd());
  }

  get length(): number {
    return this.g.edges[this.edge].comprimento;
  }

  /** Metros até o fim da aresta atual (o próximo cruzamento). */
  get toEnd(): number {
    return this.length - this.s;
  }

  /** Anda ds metros; devolve false se o caminho acabou. */
  advance(ds: number): boolean {
    this.s += ds;
    while (this.s > this.length) {
      if (this.next < 0) return false;
      this.s -= this.length;
      this.prev = this.edge;
      this.edge = this.next;
      this.next = this.g.nextEdge(this.edge, this.rnd());
    }
    return true;
  }

  /** Dá meia-volta (se a rua tiver o outro sentido). */
  turnAround(): boolean {
    const c = this.g.edges[this.edge].contraria;
    if (c < 0) return false;
    this.s = this.g.edges[c].comprimento - this.s;
    this.edge = c;
    this.prev = -1;
    this.next = this.g.nextEdge(c, this.rnd());
    return true;
  }

  /** Ponto do eixo da rua a `rel` metros da posição atual (pode passar para a aresta anterior ou a próxima). */
  at(rel: number, out: EdgeSample): EdgeSample {
    let s = this.s + rel;
    if (s < 0 && this.prev >= 0) return this.g.sample(this.prev, this.g.edges[this.prev].comprimento + s, out);
    if (s > this.length && this.next >= 0) {
      s -= this.length;
      return this.g.sample(this.next, s, out);
    }
    return this.g.sample(this.edge, s, out);
  }

  /**
   * Posição deslocada `offset` metros para a direita do sentido de marcha.
   * A direção é a média de um trecho de ±`window` m, então nas esquinas o
   * deslocamento gira aos poucos.
   */
  lanePoint(offset: number, out: EdgeSample, window = 3): EdgeSample {
    const a = this.at(-window, this.tmpA);
    const b = this.at(window, this.tmpB);
    let dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    this.at(0, out);
    if (l > 1e-3) {
      dx /= l;
      dz /= l;
      out.dx = dx;
      out.dz = dz;
    }
    // direita de quem anda para (dx, dz) com +Y para cima: (-dz, dx)
    out.x += -out.dz * offset;
    out.z += out.dx * offset;
    return out;
  }
}
