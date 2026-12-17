/** Armas do jogo: números de dano, cadência, pente e dispersão. */
export type WeaponId = 'soco' | 'faca' | 'pistola' | 'revolver' | 'submetralhadora' | 'escopeta' | 'fuzil' | 'sniper';

export interface WeaponDef {
  id: WeaponId;
  nome: string;
  /** Modelo em public/ (o soco não tem) */
  modelo?: string;
  /** Dano de cada projétil */
  dano: number;
  /** Segundos entre um tiro e outro */
  cadencia: number;
  pente: number;
  /** Alcance máximo (m) */
  alcance: number;
  /** Dispersão de cada projétil (rad) */
  dispersao: number;
  projeteis: number;
  /** Segurar o botão continua atirando */
  automatica: boolean;
  /** Tempo de recarga (s) */
  recarga: number;
  /** Corpo a corpo (soco, faca): sem munição nem mira */
  corpoACorpo?: boolean;
  /** Campo de visão da câmera ao mirar (luneta) */
  fovMira?: number;
}

export const ARMAS: Record<WeaponId, WeaponDef> = {
  soco: { id: 'soco', nome: 'Soco', dano: 18, cadencia: 0.5, pente: Infinity, alcance: 1.7, dispersao: 0, projeteis: 1, automatica: false, recarga: 0, corpoACorpo: true },
  faca: { id: 'faca', nome: 'Faca', modelo: 'models/armas/faca.glb', dano: 45, cadencia: 0.45, pente: Infinity, alcance: 1.9, dispersao: 0, projeteis: 1, automatica: false, recarga: 0, corpoACorpo: true },
  revolver: { id: 'revolver', nome: 'Revólver', modelo: 'models/armas/revolver.glb', dano: 48, cadencia: 0.55, pente: 6, alcance: 80, dispersao: 0.008, projeteis: 1, automatica: false, recarga: 2.2 },
  submetralhadora: { id: 'submetralhadora', nome: 'Submetralhadora', modelo: 'models/armas/submetralhadora.glb', dano: 15, cadencia: 0.07, pente: 30, alcance: 55, dispersao: 0.03, projeteis: 1, automatica: true, recarga: 1.6 },
  sniper: { id: 'sniper', nome: 'Rifle de precisão', modelo: 'models/armas/sniper.glb', dano: 110, cadencia: 1.3, pente: 5, alcance: 300, dispersao: 0.001, projeteis: 1, automatica: false, recarga: 2.8, fovMira: 18 },
  pistola: { id: 'pistola', nome: 'Pistola', modelo: 'models/armas/pistola.glb', dano: 26, cadencia: 0.22, pente: 15, alcance: 70, dispersao: 0.012, projeteis: 1, automatica: false, recarga: 1.3 },
  escopeta: { id: 'escopeta', nome: 'Escopeta', modelo: 'models/armas/escopeta.glb', dano: 14, cadencia: 0.85, pente: 6, alcance: 35, dispersao: 0.06, projeteis: 8, automatica: false, recarga: 2.4 },
  fuzil: { id: 'fuzil', nome: 'Fuzil', modelo: 'models/armas/fuzil.glb', dano: 24, cadencia: 0.1, pente: 30, alcance: 110, dispersao: 0.018, projeteis: 1, automatica: true, recarga: 2.0 },
};

export const ORDEM: WeaponId[] = ['soco', 'faca', 'pistola', 'revolver', 'submetralhadora', 'escopeta', 'fuzil', 'sniper'];

/**
 * O que o jogador carrega: armas, munição no pente e na reserva.
 * Não depende de Three.js para dar para testar sozinho.
 */
export class Inventory {
  atual: WeaponId = 'soco';
  readonly possui = new Set<WeaponId>(['soco']);
  readonly pente: Record<WeaponId, number> = { soco: Infinity, faca: Infinity, pistola: 0, revolver: 0, submetralhadora: 0, escopeta: 0, fuzil: 0, sniper: 0 };
  readonly reserva: Record<WeaponId, number> = { soco: Infinity, faca: Infinity, pistola: 0, revolver: 0, submetralhadora: 0, escopeta: 0, fuzil: 0, sniper: 0 };
  private espera = 0;
  private recarregando = 0;

  get def(): WeaponDef {
    return ARMAS[this.atual];
  }

  get recarregandoAgora(): boolean {
    return this.recarregando > 0;
  }

  /** Dá uma arma (ou só munição, se já tiver). */
  give(id: WeaponId, municao: number): void {
    const novo = !this.possui.has(id);
    this.possui.add(id);
    if (ARMAS[id].corpoACorpo) return;
    this.reserva[id] += municao;
    if (novo) this.fillMag(id);
  }

  private fillMag(id: WeaponId): void {
    const falta = ARMAS[id].pente - this.pente[id];
    const tira = Math.min(falta, this.reserva[id]);
    this.pente[id] += tira;
    this.reserva[id] -= tira;
  }

  select(id: WeaponId): boolean {
    if (!this.possui.has(id) || id === this.atual) return false;
    this.atual = id;
    this.recarregando = 0;
    this.espera = Math.max(this.espera, 0.25);
    return true;
  }

  /** Próxima (dir = 1) ou anterior (dir = -1) arma que o jogador tem. */
  cycle(dir: 1 | -1): void {
    const tem = ORDEM.filter((w) => this.possui.has(w));
    const i = tem.indexOf(this.atual);
    this.select(tem[(i + dir + tem.length) % tem.length]);
  }

  /** Começa a recarregar; devolve false se não precisa ou não tem munição. */
  reload(): boolean {
    const d = this.def;
    if (this.recarregando > 0 || d.corpoACorpo) return false;
    if (this.pente[d.id] >= d.pente || this.reserva[d.id] <= 0) return false;
    this.recarregando = d.recarga;
    return true;
  }

  update(dt: number): void {
    this.espera = Math.max(0, this.espera - dt);
    if (this.recarregando > 0) {
      this.recarregando -= dt;
      if (this.recarregando <= 0) {
        this.recarregando = 0;
        this.fillMag(this.atual);
      }
    }
  }

  /**
   * Tenta disparar agora. Devolve true se saiu o tiro (e gasta a munição).
   * Com o pente vazio, começa a recarregar sozinho.
   */
  tryFire(): boolean {
    const d = this.def;
    if (this.espera > 0 || this.recarregando > 0) return false;
    if (this.pente[d.id] <= 0) {
      this.reload();
      return false;
    }
    this.pente[d.id] -= 1;
    this.espera = d.cadencia;
    if (this.pente[d.id] <= 0) this.reload();
    return true;
  }

  /** Perde tudo menos o soco (preso ou morto). */
  clear(): void {
    for (const w of ORDEM) {
      if (w === 'soco') continue;
      this.possui.delete(w);
      if (ARMAS[w].corpoACorpo) continue;
      this.pente[w] = 0;
      this.reserva[w] = 0;
    }
    this.atual = 'soco';
  }
}
