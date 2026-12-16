import { describe, expect, it } from 'vitest';
import { Wanted } from './wanted';

const p = (x: number, z: number) => ({ x, y: 0, z });

describe('Wanted', () => {
  it('cada crime dá o nível mínimo e nunca baixa', () => {
    const w = new Wanted();
    w.commit('roubo_carro', p(0, 0));
    expect(w.estrelas).toBe(1);
    w.commit('assalto_banco', p(0, 0));
    expect(w.estrelas).toBe(3);
    w.commit('atropelamento', p(0, 0));
    expect(w.estrelas).toBe(3);
  });

  it('matar vários policiais com 4 estrelas leva a 5', () => {
    const w = new Wanted();
    w.commit('matar_policial', p(0, 0));
    expect(w.estrelas).toBe(4);
    w.commit('matar_policial', p(0, 0));
    w.commit('matar_policial', p(0, 0));
    expect(w.estrelas).toBe(5);
  });

  it('perde as estrelas fora da área de busca e sem ser visto', () => {
    const w = new Wanted();
    w.commit('assalto_loja', p(0, 0));
    const longe = p(w.raioBusca + 50, 0);
    for (let t = 0; t < w.tempoParaPerder - 1; t++) w.update(1, longe, false);
    expect(w.estrelas).toBe(2);
    w.update(2, longe, false);
    expect(w.estrelas).toBe(0);
  });

  it('ser visto zera o tempo e move o centro da busca', () => {
    const w = new Wanted();
    w.commit('tiro', p(0, 0));
    w.update(5, p(500, 0), false);
    w.update(0.1, p(500, 0), true);
    expect(w.semVer).toBe(0);
    expect(w.ultimaVista.x).toBe(500);
  });

  it('avisa quando muda', () => {
    const w = new Wanted();
    const log: number[] = [];
    w.onChange = (n) => log.push(n);
    w.commit('tiro', p(0, 0));
    w.clear();
    expect(log).toEqual([2, 0]);
  });
});
