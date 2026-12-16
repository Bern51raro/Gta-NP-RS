/**
 * Laço do jogo com passo fixo: a lógica e a física rodam sempre a 60 Hz,
 * o desenho roda na taxa do monitor. `alpha` (0..1) diz quanto do próximo
 * passo já passou, para interpolar posições na hora de desenhar.
 */
export const FIXED_DT = 1 / 60;
/** Evita a "espiral da morte" quando a aba volta de segundo plano. */
export const MAX_FRAME_TIME = 0.25;

export class FixedStepClock {
  private accumulator = 0;

  constructor(readonly dt = FIXED_DT, readonly maxFrameTime = MAX_FRAME_TIME) {}

  /** Recebe o tempo real do quadro (s) e devolve quantos passos fixos rodar. */
  advance(frameTime: number): { steps: number; alpha: number } {
    this.accumulator += Math.min(Math.max(frameTime, 0), this.maxFrameTime);
    let steps = 0;
    while (this.accumulator >= this.dt) {
      this.accumulator -= this.dt;
      steps++;
    }
    return { steps, alpha: this.accumulator / this.dt };
  }
}

export interface LoopHandlers {
  fixedUpdate(dt: number): void;
  render(alpha: number, frameTime: number): void;
}

export function startLoop(handlers: LoopHandlers): () => void {
  const clock = new FixedStepClock();
  let last = performance.now();
  let raf = 0;
  const frame = (now: number) => {
    const frameTime = (now - last) / 1000;
    last = now;
    const { steps, alpha } = clock.advance(frameTime);
    for (let i = 0; i < steps; i++) handlers.fixedUpdate(clock.dt);
    handlers.render(alpha, frameTime);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
