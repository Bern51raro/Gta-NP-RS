/**
 * Barramento de eventos tipado. Os sistemas (polícia, pedestres, HUD) se
 * comunicam por aqui sem depender diretamente uns dos outros.
 */
export interface GameEvents {
  jogador_pulou: { x: number; y: number; z: number };
  jogador_aterrissou: { velocidadeQueda: number };
  ponteiro_travado: { travado: boolean };
  entrou_no_veiculo: { veiculo: string };
  saiu_do_veiculo: { veiculo: string };
  /** Um carro do trânsito buzinou (para o áudio, na fase 5). */
  buzina: { x: number; y: number; z: number };
  /** O carro do jogador bateu num carro do trânsito. */
  batida: { x: number; y: number; z: number };
  /** O jogador atropelou um pedestre (vai contar para a polícia). */
  pedestre_atropelado: { x: number; y: number; z: number };
  /** O jogador tirou o motorista e levou o carro. */
  carro_roubado: { x: number; y: number; z: number; veiculo: string };
  /** Alguém atirou (pedestres fogem, a polícia ouve). */
  tiro_disparado: { x: number; y: number; z: number; autor: 'jogador' | 'policia'; arma?: string };
  /** Uma pessoa levou dano. */
  pessoa_ferida: { x: number; y: number; z: number; tipo: 'civil' | 'policial'; morreu: boolean; autor: 'jogador' | 'policia' };
  /** Mudou o nível de procurado. */
  procurado: { estrelas: number };
  /** O jogador pegou dinheiro de um assalto. */
  dinheiro: { valor: number; motivo: string };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => set!.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((h) => (h as Handler<E[K]>)(payload));
  }
}

export const events = new EventBus();
