import { events } from './events';

/**
 * Teclado e mouse. As ações são nomeadas (frente, correr...) para que
 * depois seja fácil adicionar controle de videogame e remapear teclas.
 */
export type Action =
  | 'frente'
  | 'tras'
  | 'esquerda'
  | 'direita'
  | 'correr'
  | 'pular'
  | 'entrar'
  | 'resetar'
  | 'atirar'
  | 'mirar'
  | 'arma1'
  | 'arma2'
  | 'arma3'
  | 'arma4'
  | 'arma5'
  | 'arma6'
  | 'arma7'
  | 'arma8'
  | 'proximaArma'
  | 'armaAnterior'
  | 'mapa';

const KEYMAP: Record<string, Action> = {
  KeyW: 'frente',
  ArrowUp: 'frente',
  KeyS: 'tras',
  ArrowDown: 'tras',
  KeyA: 'esquerda',
  ArrowLeft: 'esquerda',
  KeyD: 'direita',
  ArrowRight: 'direita',
  ShiftLeft: 'correr',
  ShiftRight: 'correr',
  Space: 'pular', // no carro: freio de mão
  KeyF: 'entrar',
  KeyE: 'entrar',
  KeyR: 'resetar', // a pé: recarregar
  Digit1: 'arma1',
  Digit2: 'arma2',
  Digit3: 'arma3',
  Digit4: 'arma4',
  Digit5: 'arma5',
  Digit6: 'arma6',
  Digit7: 'arma7',
  Digit8: 'arma8',
  KeyQ: 'armaAnterior',
  KeyM: 'mapa',
};

export class Input {
  private down = new Set<Action>();
  private pressedThisStep = new Set<Action>();
  /** Movimento do mouse acumulado desde a última leitura (pixels). */
  private mouseDX = 0;
  private mouseDY = 0;
  pointerLocked = false;

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const action = KEYMAP[e.code];
      if (!action) return;
      e.preventDefault();
      if (!this.down.has(action)) this.pressedThisStep.add(action);
      this.down.add(action);
    });
    window.addEventListener('keyup', (e) => {
      const action = KEYMAP[e.code];
      if (action) this.down.delete(action);
    });
    window.addEventListener('blur', () => this.down.clear());

    target.addEventListener('click', () => {
      if (!this.pointerLocked) target.requestPointerLock?.();
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === target;
      events.emit('ponteiro_travado', { travado: this.pointerLocked });
    });
    // botão esquerdo atira, direito mira (só com o mouse travado no jogo)
    const BOTAO: Record<number, Action> = { 0: 'atirar', 2: 'mirar' };
    window.addEventListener('mousedown', (e) => {
      const a = BOTAO[e.button];
      if (!a || !this.pointerLocked) return;
      if (!this.down.has(a)) this.pressedThisStep.add(a);
      this.down.add(a);
    });
    window.addEventListener('mouseup', (e) => {
      const a = BOTAO[e.button];
      if (a) this.down.delete(a);
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => {
      if (!this.pointerLocked || !e.deltaY) return;
      this.pressedThisStep.add(e.deltaY > 0 ? 'proximaArma' : 'armaAnterior');
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
  }

  /** Para testes automáticos: aperta ou solta uma ação. */
  simulate(action: Action, down: boolean): void {
    if (down) {
      if (!this.down.has(action)) this.pressedThisStep.add(action);
      this.down.add(action);
    } else this.down.delete(action);
  }

  isDown(action: Action): boolean {
    return this.down.has(action);
  }

  /** Verdadeiro só no passo em que a tecla foi apertada. */
  wasPressed(action: Action): boolean {
    return this.pressedThisStep.has(action);
  }

  /** Chamar no fim de cada passo fixo. */
  endStep(): void {
    this.pressedThisStep.clear();
  }

  consumeMouse(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = this.mouseDY = 0;
    return d;
  }
}
