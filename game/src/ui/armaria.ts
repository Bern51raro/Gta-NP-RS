import { ARMAS, type WeaponId } from '../combat/weapons';

/** O que a loja de armas vende. Preço da arma já vem com munição. */
export interface ItemArmaria {
  id: WeaponId | 'colete';
  preco: number;
  /** Balas que vêm junto (arma) ou que se compram de novo (munição) */
  balas: number;
  precoMunicao: number;
}

export const CATALOGO: ItemArmaria[] = [
  { id: 'faca', preco: 150, balas: 0, precoMunicao: 0 },
  { id: 'pistola', preco: 600, balas: 45, precoMunicao: 80 },
  { id: 'revolver', preco: 1100, balas: 24, precoMunicao: 90 },
  { id: 'escopeta', preco: 1800, balas: 18, precoMunicao: 120 },
  { id: 'submetralhadora', preco: 2400, balas: 90, precoMunicao: 160 },
  { id: 'fuzil', preco: 3500, balas: 90, precoMunicao: 220 },
  { id: 'sniper', preco: 5000, balas: 15, precoMunicao: 250 },
  { id: 'colete', preco: 500, balas: 0, precoMunicao: 0 },
];

export interface EstadoArmaria {
  dinheiro: number;
  possui: (id: WeaponId) => boolean;
  colete: number;
}

/**
 * Menu da loja de armas (setas ou W/S escolhem, Enter compra, Esc sai;
 * também dá para clicar). Quem cobra e entrega é o main, por `onComprar`.
 */
export class MenuArmaria {
  private readonly el = document.createElement('div');
  private readonly lista = document.createElement('div');
  private readonly rodape = document.createElement('div');
  private sel = 1;
  aberto = false;
  private estado: () => EstadoArmaria = () => ({ dinheiro: 0, possui: () => false, colete: 0 });
  /** Tenta comprar: devolve a mensagem de resultado */
  onComprar: (item: ItemArmaria, municao: boolean) => string = () => '';
  onFechar: () => void = () => {};

  constructor(titulo = 'Loja de armas') {
    this.el.id = 'armaria';
    const h = document.createElement('h2');
    h.textContent = titulo;
    this.el.append(h, this.lista, this.rodape);
    document.getElementById('hud')!.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (!this.aberto) return;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.mover(-1);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.mover(1);
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyF') this.comprar();
      else if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'KeyE') this.fechar();
      else return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  abrir(titulo: string, estado: () => EstadoArmaria): void {
    this.estado = estado;
    (this.el.querySelector('h2') as HTMLElement).textContent = titulo;
    this.aberto = true;
    this.el.classList.add('on');
    this.rodape.textContent = 'W/S ou setas escolhem · Enter compra · Esc sai';
    this.render();
  }

  fechar(): void {
    if (!this.aberto) return;
    this.aberto = false;
    this.el.classList.remove('on');
    this.onFechar();
  }

  private mover(d: number): void {
    this.sel = (this.sel + d + CATALOGO.length) % CATALOGO.length;
    this.render();
  }

  /** O que a linha faz agora: comprar a arma, comprar munição ou nada. */
  private acao(it: ItemArmaria, st: EstadoArmaria): { texto: string; preco: number; municao: boolean } | null {
    if (it.id === 'colete') return st.colete >= 100 ? null : { texto: 'Colete à prova de balas', preco: it.preco, municao: false };
    const def = ARMAS[it.id];
    if (!st.possui(it.id)) return { texto: def.nome + (it.balas ? ` + ${it.balas} balas` : ''), preco: it.preco, municao: false };
    if (def.corpoACorpo) return null;
    return { texto: `Munição: ${def.nome} + ${it.balas} balas`, preco: it.precoMunicao, municao: true };
  }

  private comprar(): void {
    const it = CATALOGO[this.sel];
    const st = this.estado();
    const a = this.acao(it, st);
    if (!a) {
      this.rodape.textContent = it.id === 'colete' ? 'Seu colete já está inteiro' : 'Você já tem essa';
      return;
    }
    this.rodape.textContent = this.onComprar(it, a.municao);
    this.render();
  }

  private render(): void {
    const st = this.estado();
    this.lista.innerHTML = '';
    CATALOGO.forEach((it, i) => {
      const a = this.acao(it, st);
      const row = document.createElement('div');
      row.className = 'item' + (i === this.sel ? ' sel' : '') + (!a ? ' tem' : a.preco > st.dinheiro ? ' caro' : '');
      const nome = document.createElement('span');
      nome.textContent = a ? a.texto : (it.id === 'colete' ? 'Colete (inteiro)' : `${ARMAS[it.id as WeaponId].nome} (já tem)`);
      const preco = document.createElement('b');
      preco.textContent = a ? `R$ ${a.preco.toLocaleString('pt-BR')}` : '✓';
      row.append(nome, preco);
      row.addEventListener('mouseenter', () => {
        this.sel = i;
        this.lista.querySelectorAll('.item').forEach((r, k) => r.classList.toggle('sel', k === i));
      });
      row.addEventListener('click', () => {
        this.sel = i;
        this.comprar();
      });
      this.lista.appendChild(row);
    });
  }
}
