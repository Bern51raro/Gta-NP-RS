import { beforeEach, describe, expect, it } from 'vitest';
import { clearSave, loadGame, saveGame, type SaveData } from './save';

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  } as Storage;
});

const exemplo: SaveData = {
  versao: 1,
  dinheiro: 1234,
  vida: 80,
  colete: 10,
  armas: [{ id: 'pistola', pente: 7, reserva: 30 }],
  arma: 'pistola',
  pos: { x: 1, y: 2, z: 3, yaw: 0.5 },
  fechados: { 'Banco@10': 400 },
  tempoDeJogo: 100,
  quando: 0,
};

describe('save', () => {
  it('salva e carrega o mesmo jogo', () => {
    expect(saveGame(exemplo)).toBe(true);
    expect(loadGame()).toEqual(exemplo);
  });
  it('ignora dados quebrados ou de outra versão', () => {
    mem.set('gta-np-save-v1', '{quebrado');
    expect(loadGame()).toBeNull();
    mem.set('gta-np-save-v1', JSON.stringify({ ...exemplo, versao: 2 }));
    expect(loadGame()).toBeNull();
  });
  it('novo jogo apaga o save', () => {
    saveGame(exemplo);
    clearSave();
    expect(loadGame()).toBeNull();
  });
});
