import { describe, expect, it } from 'vitest';
import { boundsSizeMeters, contains, makeProjection } from './geo';
import area from './mapArea.json';

describe('projeção local', () => {
  const proj = makeProjection(area.origem);

  it('a origem fica no ponto zero', () => {
    const p = proj.toLocal(area.origem);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(0, 6);
  });

  it('ida e volta preserva a coordenada', () => {
    const p = { lat: -29.36, lon: -51.1 };
    const back = proj.toLatLon(proj.toLocal(p));
    expect(back.lat).toBeCloseTo(p.lat, 9);
    expect(back.lon).toBeCloseTo(p.lon, 9);
  });

  it('norte é -Z e leste é +X', () => {
    const aldeia = area.pontos.find((p) => p.id === 'aldeia-do-imigrante')!;
    const p = proj.toLocal(aldeia);
    expect(p.z).toBeLessThan(0); // a Aldeia fica ao norte da praça
    expect(p.x).toBeGreaterThan(0); // e a leste
    // cerca de 600 m de distância
    expect(Math.hypot(p.x, p.z)).toBeGreaterThan(400);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(800);
  });
});

describe('área do mapa', () => {
  it('inclui todos os pontos marcados, com a Aldeia do Imigrante', () => {
    for (const p of area.pontos) expect(contains(area.limites, p)).toBe(true);
  });

  it('tem por volta de 4 km de lado', () => {
    const { largura, altura } = boundsSizeMeters(area.limites);
    expect(largura).toBeGreaterThan(3500);
    expect(largura).toBeLessThan(4500);
    expect(altura).toBeGreaterThan(3500);
    expect(altura).toBeLessThan(4800);
  });
});
