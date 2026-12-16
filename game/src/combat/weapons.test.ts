import { describe, expect, it } from 'vitest';
import { Inventory } from './weapons';

describe('Inventory', () => {
  it('começa só com o soco', () => {
    const inv = new Inventory();
    expect(inv.atual).toBe('soco');
    expect(inv.tryFire()).toBe(true);
    expect(inv.tryFire()).toBe(false); // cadência
  });

  it('pega arma, enche o pente e gasta munição', () => {
    const inv = new Inventory();
    inv.give('pistola', 45);
    inv.select('pistola');
    inv.update(1);
    expect(inv.pente.pistola).toBe(15);
    expect(inv.reserva.pistola).toBe(30);
    expect(inv.tryFire()).toBe(true);
    expect(inv.pente.pistola).toBe(14);
  });

  it('recarrega sozinho quando o pente esvazia', () => {
    const inv = new Inventory();
    inv.give('escopeta', 6);
    inv.select('escopeta');
    for (let i = 0; i < 6; i++) {
      inv.update(1);
      expect(inv.tryFire()).toBe(true);
    }
    expect(inv.pente.escopeta).toBe(0);
    expect(inv.recarregandoAgora).toBe(false); // sem reserva, não recarrega
    inv.give('escopeta', 10);
    inv.update(1);
    expect(inv.tryFire()).toBe(false);
    expect(inv.recarregandoAgora).toBe(true);
    inv.update(3);
    expect(inv.pente.escopeta).toBe(6);
    expect(inv.reserva.escopeta).toBe(4);
  });

  it('troca de arma só entre as que tem', () => {
    const inv = new Inventory();
    inv.give('fuzil', 60);
    inv.cycle(1);
    expect(inv.atual).toBe('fuzil');
    inv.cycle(1);
    expect(inv.atual).toBe('soco');
    expect(inv.select('escopeta')).toBe(false);
  });

  it('perde as armas ao ser preso', () => {
    const inv = new Inventory();
    inv.give('pistola', 30);
    inv.select('pistola');
    inv.clear();
    expect(inv.atual).toBe('soco');
    expect(inv.possui.has('pistola')).toBe(false);
  });
});
