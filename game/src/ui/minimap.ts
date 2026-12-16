import type { CityData } from '../world/cityData';

/** Metros por pixel da imagem base do mapa. */
const ESCALA = 2;

export type TipoIcone = 'banco' | 'loja' | 'hospital' | 'policia' | 'marco';

export interface Icone {
  x: number;
  z: number;
  tipo: TipoIcone;
  nome: string;
}

export interface Blip {
  x: number;
  z: number;
  cor: string;
  /** Tamanho em pixels da tela */
  r?: number;
}

export interface MinimapState {
  x: number;
  z: number;
  /** Para onde o jogador olha (yaw do personagem/carro) */
  yaw: number;
  /** Yaw da câmera: o minimapa gira com ela, como nos GTA */
  camYaw: number;
  /** Metros do centro até a borda */
  alcance: number;
  policia: Blip[];
  /** Área de busca da polícia (círculo vermelho) */
  busca: { x: number; z: number; r: number } | null;
  /** Mapa grande aberto (tecla M) */
  grande: boolean;
}

const CORES: Record<TipoIcone, string> = {
  banco: '#2fbf5a',
  loja: '#f0b429',
  hospital: '#ff4d4d',
  policia: '#3d7bff',
  marco: '#c58cff',
};
const LETRA: Record<TipoIcone, string> = { banco: '$', loja: 'L', hospital: '+', policia: 'P', marco: '★' };

/**
 * Minimapa redondo no canto (gira com a câmera) e mapa grande com a tecla M.
 * As ruas, áreas e prédios são desenhados uma vez numa imagem; a cada quadro
 * só se recorta o pedaço em volta do jogador e se desenham os ícones.
 */
export class Minimap {
  private readonly base = document.createElement('canvas');
  private readonly mini: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly grandeEl: HTMLDivElement;
  private readonly grandeCanvas: HTMLCanvasElement;
  private readonly gctx: CanvasRenderingContext2D;
  private readonly minX: number;
  private readonly minZ: number;
  icones: Icone[] = [];
  private t = 0;

  constructor(city: CityData) {
    const L = city.limites;
    this.minX = L.minX;
    this.minZ = L.minZ;
    this.base.width = Math.ceil((L.maxX - L.minX) / ESCALA);
    this.base.height = Math.ceil((L.maxZ - L.minZ) / ESCALA);
    this.desenharBase(city);

    this.mini = document.createElement('canvas');
    this.mini.id = 'hud-minimapa';
    this.mini.width = this.mini.height = 220 * Math.min(2, devicePixelRatio || 1);
    this.ctx = this.mini.getContext('2d')!;
    document.getElementById('hud')!.appendChild(this.mini);

    this.grandeEl = document.createElement('div');
    this.grandeEl.id = 'hud-mapa';
    this.grandeCanvas = document.createElement('canvas');
    this.gctx = this.grandeCanvas.getContext('2d')!;
    const legenda = document.createElement('div');
    legenda.className = 'legenda';
    legenda.innerHTML =
      `<b>Nova Petrópolis</b>` +
      (Object.keys(CORES) as TipoIcone[])
        .map((k) => `<span><i style="background:${CORES[k]}">${LETRA[k]}</i>${{ banco: 'Banco', loja: 'Loja / posto', hospital: 'Hospital', policia: 'Polícia', marco: 'Ponto turístico' }[k]}</span>`)
        .join('') +
      `<small>M fecha o mapa</small>`;
    this.grandeEl.append(this.grandeCanvas, legenda);
    document.getElementById('hud')!.appendChild(this.grandeEl);
  }

  private px(x: number): number {
    return (x - this.minX) / ESCALA;
  }
  private pz(z: number): number {
    return (z - this.minZ) / ESCALA;
  }

  private desenharBase(city: CityData): void {
    const c = this.base.getContext('2d')!;
    c.fillStyle = '#4d6b45';
    c.fillRect(0, 0, this.base.width, this.base.height);
    const poly = (pts: number[]) => {
      c.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const x = this.px(pts[i]), y = this.pz(pts[i + 1]);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
    };
    const corArea: Record<string, string> = {
      parque: '#5f9a4c',
      praca: '#6fae58',
      grama: '#5b8a4a',
      mata: '#3a5e33',
      agua: '#4a86c5',
      cemiterio: '#6b7b63',
      quadra: '#6a8f55',
      industrial: '#6d6a66',
      estacionamento: '#7b7b7b',
    };
    for (const a of city.areas) {
      c.fillStyle = corArea[a.tipo] ?? '#5b8a4a';
      poly(a.contorno);
      c.fill();
    }
    c.fillStyle = '#8f8a83';
    for (const p of city.predios) {
      poly(p.contorno);
      c.fill();
    }
    // ruas: contorno escuro e miolo claro, as maiores por cima
    const ruas = [...city.ruas].sort((a, b) => a.largura - b.largura);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const passo of [0, 1]) {
      for (const r of ruas) {
        if (r.pedestre) continue;
        c.strokeStyle = passo === 0 ? '#2d2d30' : r.terra ? '#a08a66' : '#d9d6cf';
        c.lineWidth = Math.max(1.5, r.largura / ESCALA) + (passo === 0 ? 2 : 0);
        c.beginPath();
        for (let i = 0; i < r.pontos.length; i += 2) {
          const x = this.px(r.pontos[i]), y = this.pz(r.pontos[i + 1]);
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
    }
  }

  private icone(c: CanvasRenderingContext2D, x: number, y: number, tipo: TipoIcone, s: number): void {
    c.fillStyle = CORES[tipo];
    c.strokeStyle = '#111';
    c.lineWidth = s * 0.12;
    c.beginPath();
    c.arc(x, y, s / 2, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#fff';
    c.font = `bold ${Math.round(s * 0.68)}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(LETRA[tipo], x, y + s * 0.04);
  }

  private seta(c: CanvasRenderingContext2D, x: number, y: number, ang: number, s: number): void {
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    c.beginPath();
    c.moveTo(0, -s);
    c.lineTo(s * 0.7, s * 0.75);
    c.lineTo(0, s * 0.35);
    c.lineTo(-s * 0.7, s * 0.75);
    c.closePath();
    c.fillStyle = '#fff';
    c.strokeStyle = '#000';
    c.lineWidth = 2;
    c.fill();
    c.stroke();
    c.restore();
  }

  update(dt: number, s: MinimapState): void {
    this.t += dt;
    this.grandeEl.classList.toggle('on', s.grande);
    this.mini.style.display = s.grande ? 'none' : '';
    if (s.grande) this.desenharGrande(s);
    else this.desenharMini(s);
  }

  private desenharMini(s: MinimapState): void {
    const c = this.ctx;
    const W = this.mini.width;
    const R = W / 2;
    const k = R / s.alcance; // pixels da tela por metro
    c.save();
    c.clearRect(0, 0, W, W);
    c.beginPath();
    c.arc(R, R, R - 3, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#3d5637';
    c.fillRect(0, 0, W, W);
    // mundo -> tela: centra no jogador e gira para que a frente da câmera fique para cima
    c.translate(R, R);
    c.rotate(s.camYaw);
    c.scale(k * ESCALA, k * ESCALA);
    c.translate(-this.px(s.x), -this.pz(s.z));
    c.imageSmoothingEnabled = true;
    c.drawImage(this.base, 0, 0);
    if (s.busca) {
      c.fillStyle = `rgba(255,40,40,${0.08 + 0.05 * Math.sin(this.t * 4)})`;
      c.strokeStyle = 'rgba(255,60,60,0.8)';
      c.lineWidth = 3 / (k * ESCALA);
      c.beginPath();
      c.arc(this.px(s.busca.x), this.pz(s.busca.z), s.busca.r / ESCALA, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.restore();

    // ícones: posição girada, mas desenhados de pé; os de fora ficam na borda
    const cos = Math.cos(s.camYaw), sin = Math.sin(s.camYaw);
    const tela = (x: number, z: number, borda: boolean): [number, number] | null => {
      const dx = (x - s.x) * k, dz = (z - s.z) * k;
      let sx = dx * cos - dz * sin, sy = dx * sin + dz * cos;
      const d = Math.hypot(sx, sy);
      const max = R - 12;
      if (d > max) {
        if (!borda) return null;
        sx *= max / d;
        sy *= max / d;
      }
      return [R + sx, R + sy];
    };
    const tam = W * 0.075;
    for (const ic of this.icones) {
      const longe = Math.hypot(ic.x - s.x, ic.z - s.z) > s.alcance * 2.5;
      const p = tela(ic.x, ic.z, ic.tipo === 'banco' && !longe);
      if (p) this.icone(c, p[0], p[1], ic.tipo, tam);
    }
    const pisca = Math.floor(this.t * 5) % 2 === 0;
    for (const b of s.policia) {
      const p = tela(b.x, b.z, true);
      if (!p) continue;
      c.fillStyle = b.cor === 'sirene' ? (pisca ? '#ff3030' : '#3060ff') : b.cor;
      c.strokeStyle = '#000';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(p[0], p[1], (b.r ?? 5) * (W / 220), 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    // norte
    const n = tela(s.x, s.z - s.alcance * 10, true)!;
    c.fillStyle = '#fff';
    c.font = `bold ${Math.round(W * 0.07)}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.strokeStyle = '#000';
    c.lineWidth = 3;
    c.strokeText('N', n[0], n[1]);
    c.fillText('N', n[0], n[1]);
    // jogador
    this.seta(c, R, R, Math.PI - s.yaw + s.camYaw, W * 0.04);
    // aro
    c.strokeStyle = 'rgba(0,0,0,0.75)';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(R, R, R - 3, 0, Math.PI * 2);
    c.stroke();
  }

  private desenharGrande(s: MinimapState): void {
    const cv = this.grandeCanvas;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const c = this.gctx;
    // mostra uns 1,6 km em volta do jogador
    const k = Math.min(w, h) / (1600 / ESCALA);
    const ox = w / 2 - this.px(s.x) * k, oy = h / 2 - this.pz(s.z) * k;
    c.fillStyle = '#26351f';
    c.fillRect(0, 0, w, h);
    c.drawImage(this.base, ox, oy, this.base.width * k, this.base.height * k);
    const tela = (x: number, z: number): [number, number] => [ox + this.px(x) * k, oy + this.pz(z) * k];
    if (s.busca) {
      const [x, y] = tela(s.busca.x, s.busca.z);
      c.fillStyle = 'rgba(255,40,40,0.25)';
      c.beginPath();
      c.arc(x, y, (s.busca.r / ESCALA) * k, 0, Math.PI * 2);
      c.fill();
    }
    const tam = 18 * dpr;
    c.font = `600 ${Math.round(12 * dpr)}px system-ui, sans-serif`;
    for (const ic of this.icones) {
      const [x, y] = tela(ic.x, ic.z);
      this.icone(c, x, y, ic.tipo, tam);
    }
    // nomes dos bancos e marcos
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = `600 ${Math.round(12 * dpr)}px system-ui, sans-serif`;
    for (const ic of this.icones) {
      if (ic.tipo !== 'banco' && ic.tipo !== 'marco') continue;
      const [x, y] = tela(ic.x, ic.z);
      c.strokeStyle = 'rgba(0,0,0,0.8)';
      c.lineWidth = 3 * dpr;
      c.strokeText(ic.nome, x + tam * 0.7, y);
      c.fillStyle = '#fff';
      c.fillText(ic.nome, x + tam * 0.7, y);
    }
    for (const b of s.policia) {
      const [x, y] = tela(b.x, b.z);
      c.fillStyle = b.cor === 'sirene' ? '#ff3030' : b.cor;
      c.beginPath();
      c.arc(x, y, 5 * dpr, 0, Math.PI * 2);
      c.fill();
    }
    const [px, py] = tela(s.x, s.z);
    this.seta(c, px, py, Math.PI - s.yaw, 11 * dpr);
  }
}
