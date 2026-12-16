/**
 * Nível de procurado (0 a 5 estrelas). Cada crime tem um nível mínimo; as
 * estrelas somem quando o jogador fica fora da área de busca e longe da
 * vista da polícia por um tempo.
 */
export type Crime =
  | 'agressao'
  | 'atropelamento'
  | 'roubo_carro'
  | 'tiro'
  | 'ferir_civil'
  | 'matar_civil'
  | 'assalto_loja'
  | 'assalto_banco'
  | 'ferir_policial'
  | 'matar_policial';

export const NIVEL_CRIME: Record<Crime, number> = {
  agressao: 1,
  atropelamento: 1,
  roubo_carro: 1,
  tiro: 2,
  ferir_civil: 2,
  matar_civil: 3,
  assalto_loja: 2,
  assalto_banco: 3,
  ferir_policial: 3,
  matar_policial: 4,
};

export interface Ponto {
  x: number;
  y: number;
  z: number;
}

export class Wanted {
  estrelas = 0;
  /** Onde a polícia viu o jogador pela última vez (centro da busca). */
  readonly ultimaVista: Ponto = { x: 0, y: 0, z: 0 };
  /** Segundos sem ser visto (conta mais rápido fora da área de busca). */
  semVer = 0;
  private policiaisMortos = 0;
  /** Chamado quando o número de estrelas muda. */
  onChange: (estrelas: number, antes: number) => void = () => {};

  get raioBusca(): number {
    return 70 + 45 * this.estrelas;
  }

  /** Tempo fora da busca para perder as estrelas (s). */
  get tempoParaPerder(): number {
    return 8 + 5 * this.estrelas;
  }

  commit(c: Crime, onde: Ponto): void {
    let n = NIVEL_CRIME[c];
    if (c === 'matar_policial') {
      this.policiaisMortos++;
      if (this.estrelas >= 4 && this.policiaisMortos >= 3) n = 5;
    }
    this.see(onde);
    if (n > this.estrelas) this.set(n);
  }

  /** A polícia viu o jogador agora. */
  see(onde: Ponto): void {
    this.ultimaVista.x = onde.x;
    this.ultimaVista.y = onde.y;
    this.ultimaVista.z = onde.z;
    this.semVer = 0;
  }

  update(dt: number, jogador: Ponto, visto: boolean): void {
    if (!this.estrelas) return;
    if (visto) {
      this.see(jogador);
      return;
    }
    const fora = Math.hypot(jogador.x - this.ultimaVista.x, jogador.z - this.ultimaVista.z) > this.raioBusca;
    this.semVer += dt * (fora ? 1 : 0.3);
    if (this.semVer >= this.tempoParaPerder) this.clear();
  }

  clear(): void {
    this.policiaisMortos = 0;
    this.semVer = 0;
    this.set(0);
  }

  private set(n: number): void {
    const antes = this.estrelas;
    this.estrelas = Math.max(0, Math.min(5, n));
    if (antes !== this.estrelas) this.onChange(this.estrelas, antes);
  }
}
