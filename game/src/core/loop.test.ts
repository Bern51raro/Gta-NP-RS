import { describe, expect, it } from 'vitest';
import { FixedStepClock } from './loop';

describe('FixedStepClock', () => {
  it('roda um passo por quadro a 60 Hz', () => {
    const c = new FixedStepClock(1 / 60);
    expect(c.advance(1 / 60).steps).toBe(1);
  });

  it('acumula tempo entre quadros rápidos', () => {
    const c = new FixedStepClock(1 / 60);
    expect(c.advance(1 / 144).steps).toBe(0);
    expect(c.advance(1 / 144).steps).toBe(0);
    expect(c.advance(1 / 144).steps).toBe(1);
  });

  it('limita o tempo depois de uma pausa longa', () => {
    const c = new FixedStepClock(1 / 60, 0.25);
    expect(c.advance(10).steps).toBe(15);
  });

  it('alpha fica entre 0 e 1', () => {
    const c = new FixedStepClock(1 / 60);
    const { alpha } = c.advance(1.5 / 60);
    expect(alpha).toBeGreaterThanOrEqual(0);
    expect(alpha).toBeLessThan(1);
  });
});
