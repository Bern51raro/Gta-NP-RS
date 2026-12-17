import type { CityData } from '../world/cityData';

/** Metros por pixel da imagem base do mapa. */
const ESCALA = 2;

export type TipoIcone = 'banco' | 'loja' | 'armas' | 'oficina' | 'esconderijo' | 'hospital' | 'policia' | 'marco' | 'arma';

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
  /** Caminho do GPS até o destino (x0, z0, x1, z1, …), ou null */
  rota: number[] | null;
}

const CORES: Record<TipoIcone, string> = {
  banco: '#2fbf5a',
  loja: '#f0b429',
  armas: '#d8392f',
  oficina: '#1f6fd1',
  esconderijo: '#f2e6c4',
  hospital: '#ff4d4d',
  policia: '#3d7bff',
  marco: '#c58cff',
  arma: '#8d949c',
};
const LETRA: Record<TipoIcone, string> = { banco: '$', loja: 'L', armas: '⌖', oficina: 'O', esconderijo: 'C', hospital: '+', policia: 'P', marco: '★', arma: 'A' };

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
  /** Destino marcado no mapa (GPS), ou null */
  destino: { x: number; z: number } | null = null;
  /** Chamado quando o jogador marca ou tira o destino */
  onDestino: (d: { x: number; z: number } | null) => void = () => {};
  /** Vista do mapa grande: centro (m) e metros por pixel da tela */
  private vista = { x: 0, z: 0, mpp: 1.2 };
  private aberto = false;
  private arrasto: { x: number; y: number; vx: number; vz: number; moveu: boolean } | null = null;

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
        .map((k) => `<span><i style="background:${CORES[k]};color:${k === 'esconderijo' ? '#222' : '#fff'}">${LETRA[k]}</i>${{ banco: 'Banco', loja: 'Loja / posto', armas: 'Loja de armas', oficina: 'Oficina (conserto e pintura)', esconderijo: 'Esconderijo (salvar)', hospital: 'Hospital', policia: 'Polícia', marco: 'Ponto turístico', arma: 'Arma, colete ou vida' }[k]}</span>`)
        .join('') +
      `<span><i style="background:#ffd23a">◆</i>Destino (GPS)</span>` +
      `<small>Arraste para mover · roda do mouse: zoom<br>Clique para marcar o destino · botão direito tira<br>M ou Esc fecha o mapa</small>`;
    this.grandeEl.append(this.grandeCanvas, legenda);
    document.getElementById('hud')!.appendChild(this.grandeEl);
    this.ligarMouse();
  }

  /** Arrastar move o mapa, a roda dá zoom, clique marca o destino. */
  private ligarMouse(): void {
    const cv = this.grandeCanvas;
    const mundo = (cx: number, cy: number) => {
      const r = cv.getBoundingClientRect();
      return { x: this.vista.x + (cx - r.left - r.width / 2) * this.vista.mpp, z: this.vista.z + (cy - r.top - r.height / 2) * this.vista.mpp };
    };
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      if (e.button === 2) {
        this.marcar(null);
        return;
      }
      this.arrasto = { x: e.clientX, y: e.clientY, vx: this.vista.x, vz: this.vista.z, moveu: false };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', (e) => {
      const a = this.arrasto;
      if (!a) return;
      const dx = e.clientX - a.x, dy = e.clientY - a.y;
      if (Math.hypot(dx, dy) > 4) a.moveu = true;
      this.vista.x = a.vx - dx * this.vista.mpp;
      this.vista.z = a.vz - dy * this.vista.mpp;
    });
    cv.addEventListener('pointerup', (e) => {
      const a = this.arrasto;
      this.arrasto = null;
      if (a && !a.moveu && e.button === 0) this.marcar(mundo(e.clientX, e.clientY));
    });
    cv.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const antes = mundo(e.clientX, e.clientY);
        this.vista.mpp = Math.min(6, Math.max(0.35, this.vista.mpp * Math.exp(e.deltaY * 0.0015)));
        // zoom em direção ao cursor
        const depois = mundo(e.clientX, e.clientY);
        this.vista.x += antes.x - depois.x;
        this.vista.z += antes.z - depois.z;
      },
      { passive: false },
    );
  }

  /** Marca (ou tira, com null) o destino do GPS. */
  marcar(d: { x: number; z: number } | null): void {
    this.destino = d;
    this.onDestino(d);
  }

  /** Move a vista do mapa grande (teclas). */
  moverVista(dx: number, dz: number): void {
    this.vista.x += dx * this.vista.mpp;
    this.vista.z += dz * this.vista.mpp;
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
    c.fillStyle = tipo === 'esconderijo' ? '#222' : '#fff';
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

  private desenharRota(c: CanvasRenderingContext2D, rota: number[] | null, fx: (x: number) => number, fz: (z: number) => number, largura: number): void {
    if (!rota || rota.length < 4) return;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const [cor, lw] of [['rgba(0,0,0,0.6)', largura * 1.6], ['#b45cff', largura]] as const) {
      c.strokeStyle = cor;
      c.lineWidth = lw;
      c.beginPath();
      for (let i = 0; i < rota.length; i += 2) {
        const x = fx(rota[i]), y = fz(rota[i + 1]);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
  }

  private losango(c: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    c.beginPath();
    c.moveTo(x, y - s);
    c.lineTo(x + s * 0.7, y);
    c.lineTo(x, y + s);
    c.lineTo(x - s * 0.7, y);
    c.closePath();
    c.fillStyle = '#ffd23a';
    c.strokeStyle = '#000';
    c.lineWidth = 2;
    c.fill();
    c.stroke();
  }

  update(dt: number, s: MinimapState): void {
    this.t += dt;
    this.grandeEl.classList.toggle('on', s.grande);
    if (s.grande && !this.aberto) {
      // abre centrado no jogador
      this.vista.x = s.x;
      this.vista.z = s.z;
    }
    this.aberto = s.grande;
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
    this.desenharRota(c, s.rota, (x) => this.px(x), (z) => this.pz(z), 5 / (k * ESCALA));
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
      if (ic.tipo === 'arma') continue; // só no mapa grande
      const longe = Math.hypot(ic.x - s.x, ic.z - s.z) > s.alcance * 2.5;
      const p = tela(ic.x, ic.z, ic.tipo === 'banco' && !longe);
      if (p) this.icone(c, p[0], p[1], ic.tipo, tam);
    }
    if (this.destino) {
      const p = tela(this.destino.x, this.destino.z, true)!;
      this.losango(c, p[0], p[1], W * 0.045);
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
    // vista que o jogador move e aproxima; k = pixels do canvas por pixel da imagem base
    const k = (ESCALA / this.vista.mpp) * dpr;
    const ox = w / 2 - this.px(this.vista.x) * k, oy = h / 2 - this.pz(this.vista.z) * k;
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
    c.save();
    c.translate(ox, oy);
    c.scale(k, k);
    this.desenharRota(c, s.rota, (x) => this.px(x), (z) => this.pz(z), (6 * dpr) / k);
    c.restore();
    if (this.destino) {
      const [dx, dy] = tela(this.destino.x, this.destino.z);
      this.losango(c, dx, dy, 14 * dpr);
    }
    const [px, py] = tela(s.x, s.z);
    this.seta(c, px, py, Math.PI - s.yaw, 11 * dpr);
    // escala
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.font = `600 ${Math.round(12 * dpr)}px system-ui, sans-serif`;
    c.textAlign = 'left';
    const m100 = (100 / this.vista.mpp) * dpr;
    c.fillRect(20 * dpr, h - 30 * dpr, m100, 3 * dpr);
    c.fillText('100 m', 20 * dpr, h - 38 * dpr);
  }
}
