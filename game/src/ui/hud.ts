import type * as THREE from 'three';

export interface HudState {
  position: THREE.Vector3;
  speedKmh: number;
  /** Dica de tecla no centro inferior ("F entrar no carro"). */
  prompt: string;
  estrelas: number;
  /** As estrelas piscam quando a polícia não está vendo o jogador */
  sumindo: boolean;
  dinheiro: number;
  vida: number;
  colete: number;
  arma: string;
  municao: string;
  mirando: boolean;
  /** 0..1 rendendo o caixa, ou -1 */
  assalto: number;
  /** Mostra o velocímetro (no carro) */
  noCarro: boolean;
}

const fmt = new Intl.NumberFormat('pt-BR');

/** HUD: estrelas, dinheiro, vida, colete, arma, mira, velocímetro e avisos. O minimapa vem na fase 5. */
export class Hud {
  private readonly stats = document.getElementById('hud-stats')!;
  private readonly estrelas = document.getElementById('hud-estrelas')!;
  private readonly dinheiro = document.getElementById('hud-dinheiro')!;
  private readonly vida = document.getElementById('hud-vida')!;
  private readonly colete = document.getElementById('hud-colete')!;
  private readonly arma = document.getElementById('hud-arma')!;
  private readonly mira = document.getElementById('hud-mira')!;
  private readonly assalto = document.getElementById('hud-assalto')!;
  private readonly assaltoBarra = document.getElementById('hud-assalto-barra')!;
  private readonly aviso = document.getElementById('hud-aviso')!;
  private avisoAte = 0;
  private last = '';
  private dinheiroMostrado = 0;

  /** Mensagem grande no meio da tela por alguns segundos. */
  show(titulo: string, sub = '', cor = '#fff', segundos = 3): void {
    this.aviso.innerHTML = `<span style="color:${cor}">${titulo}</span>${sub ? `<small>${sub}</small>` : ''}`;
    this.aviso.classList.add('on');
    this.avisoAte = performance.now() + segundos * 1000;
  }
  private readonly speed = document.getElementById('hud-speed')!;
  private readonly prompt = document.getElementById('hud-prompt')!;
  private frames = 0;
  private elapsed = 0;
  private lastPrompt = '';

  update(frameTime: number, renderer: THREE.WebGLRenderer, s: HudState): void {
    if (s.prompt !== this.lastPrompt) {
      this.prompt.textContent = s.prompt;
      this.prompt.style.opacity = s.prompt ? '1' : '0';
      this.lastPrompt = s.prompt;
    }
    this.speed.textContent = s.noCarro ? `${Math.round(s.speedKmh)} km/h` : '';
    if (this.avisoAte && performance.now() > this.avisoAte) {
      this.aviso.classList.remove('on');
      this.avisoAte = 0;
    }
    // o dinheiro sobe aos poucos, como nos GTA
    this.dinheiroMostrado += (s.dinheiro - this.dinheiroMostrado) * Math.min(1, frameTime * 6);
    if (Math.abs(s.dinheiro - this.dinheiroMostrado) < 1) this.dinheiroMostrado = s.dinheiro;
    const chave = [s.estrelas, s.sumindo, Math.round(this.dinheiroMostrado), Math.round(s.vida), Math.round(s.colete), s.arma, s.municao, s.mirando, s.assalto.toFixed(2)].join('|');
    if (chave !== this.last) {
      this.last = chave;
      let st = '';
      for (let i = 0; i < 5; i++) st += `<span class="${i < s.estrelas ? 'on' : ''}">★</span>`;
      this.estrelas.innerHTML = st;
      this.estrelas.classList.toggle('pisca', s.estrelas > 0 && s.sumindo);
      this.dinheiro.textContent = `R$ ${fmt.format(Math.round(this.dinheiroMostrado))}`;
      this.vida.style.width = `${Math.max(0, s.vida)}%`;
      this.colete.style.width = `${Math.max(0, s.colete)}%`;
      this.arma.textContent = s.municao ? `${s.arma} · ${s.municao}` : s.arma;
      this.mira.classList.toggle('on', s.mirando);
      this.assalto.classList.toggle('on', s.assalto >= 0);
      this.assaltoBarra.style.width = `${Math.max(0, s.assalto) * 100}%`;
    }

    this.frames++;
    this.elapsed += frameTime;
    if (this.elapsed < 0.5) return;
    const fps = Math.round(this.frames / this.elapsed);
    this.frames = 0;
    this.elapsed = 0;
    const p = s.position;
    const info = renderer.info.render;
    this.stats.textContent =
      `${fps} FPS · ${info.calls} draw calls · ${(info.triangles / 1000).toFixed(0)}k tri\n` +
      `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}  z ${p.z.toFixed(1)}`;
  }
}
