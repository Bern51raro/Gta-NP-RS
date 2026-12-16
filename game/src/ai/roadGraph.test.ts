import { describe, expect, it } from 'vitest';
import type { CityData, Rua } from '../world/cityData';
import { RoadGraph, type EdgeSample } from './roadGraph';

const rua = (id: string, pontos: number[], extra: Partial<Rua> = {}): Rua => ({
  id,
  tipo: 'residential',
  largura: 8,
  calcada: 2,
  pontos,
  alturas: pontos.filter((_, i) => i % 2 === 0).map(() => 0),
  ...extra,
});

// Cruzamento em "+": rua leste-oeste de mão dupla e rua norte-sul de mão única (para +Z)
const city = {
  ruas: [
    rua('lo', [-20, 0, -10, 0, 0, 0, 10, 0, 20, 0]),
    rua('ns', [0, -20, 0, -10, 0, 0, 0, 10, 0, 20], { maoUnica: true }),
  ],
} as unknown as CityData;

describe('RoadGraph', () => {
  const g = RoadGraph.fromCity(city, { incluir: () => true, maoUnica: true });

  it('cria um nó no cruzamento e nas pontas', () => {
    expect(g.nodes.length).toBe(5);
    const centro = g.nodes.find((n) => n.x === 0 && n.z === 0)!;
    // saem: leste, oeste (mão dupla) e sul (mão única para +Z)
    expect(centro.saidas.length).toBe(3);
  });

  it('respeita a mão única', () => {
    // 2 trechos de mão dupla x 2 sentidos + 2 trechos de mão única
    expect(g.edges.length).toBe(6);
    const paraNorte = g.edges.filter((e) => e.rua.id === 'ns' && e.pts[5] < e.pts[2]);
    expect(paraNorte.length).toBe(0);
  });

  it('amostra ponto e direção ao longo da aresta', () => {
    const e = g.edges.find((e) => e.rua.id === 'lo' && e.pts[0] === -20)!;
    expect(e.comprimento).toBeCloseTo(20);
    const s: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
    g.sample(e.id, 15, s);
    expect(s.x).toBeCloseTo(-5);
    expect(s.dx).toBeCloseTo(1);
  });

  it('no cruzamento não dá meia-volta', () => {
    const e = g.edges.find((e) => e.rua.id === 'lo' && e.pts[0] === -20)!;
    for (let i = 0; i < 20; i++) expect(g.nextEdge(e.id, i / 20)).not.toBe(e.contraria);
  });

  it('em rua sem saída volta pela contrária', () => {
    const e = g.edges.find((e) => e.rua.id === 'lo' && e.pts[0] === 0 && e.pts[e.pts.length - 3] === 20)!;
    expect(g.nextEdge(e.id, 0.5)).toBe(e.contraria);
  });

  it('acha a aresta mais próxima', () => {
    const n = g.nearest(5, 1)!;
    expect(g.edges[n.edge].rua.id).toBe('lo');
    expect(n.d).toBeCloseTo(1);
  });

  it('pedestres andam nos dois sentidos da mão única', () => {
    const p = RoadGraph.fromCity(city, { incluir: () => true, maoUnica: false });
    expect(p.edges.length).toBe(8);
  });
});
