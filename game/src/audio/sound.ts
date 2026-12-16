import { events } from '../core/events';

/** Posição de quem ouve (câmera) e para onde ela olha, para o som 3D simples. */
export interface Ouvinte {
  x: number;
  y: number;
  z: number;
  /** yaw da câmera (olha para -Z quando 0) */
  yaw: number;
}

export interface SomContinuo {
  /** Motor do carro do jogador: rotação 0..1 e acelerador 0..1, ou null a pé */
  motor: { rpm: number; carga: number } | null;
  /** Viatura mais perto com sirene ligada (distância em m), ou null */
  sirene: number | null;
  /** Alarme da loja ou banco tocando */
  alarme: boolean;
}

/**
 * Todo o som do jogo é sintetizado com Web Audio (nenhum arquivo para baixar):
 * tiros, sirene, motor, buzina, batidas, dinheiro e alarme.
 * O contexto de áudio só começa depois do primeiro clique (regra dos navegadores).
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private ruido!: AudioBuffer;
  private motor: { osc: OscillatorNode; osc2: OscillatorNode; filtro: BiquadFilterNode; gain: GainNode } | null = null;
  private sirene: { osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  private alarme: { osc: OscillatorNode; gain: GainNode } | null = null;
  private ouvinte: Ouvinte = { x: 0, y: 0, z: 0, yaw: 0 };
  private t = 0;
  volume = 0.8;

  constructor() {
    const start = () => this.start();
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);

    events.on('tiro_disparado', (e) => this.tiro(e.arma ?? 'pistola', e.x, e.y, e.z));
    events.on('buzina', (e) => this.buzina(e.x, e.y, e.z));
    events.on('batida', (e) => this.batida(e.x, e.y, e.z, 1));
    events.on('pedestre_atropelado', (e) => this.batida(e.x, e.y, e.z, 0.5));
    events.on('dinheiro', () => this.dinheiro());
    events.on('jogador_aterrissou', ({ velocidadeQueda }) => {
      if (velocidadeQueda > 4) this.ruidoCurto(0.05, 600, 0.25 * Math.min(1, velocidadeQueda / 10), 0);
    });
    events.on('entrou_no_veiculo', () => this.porta());
    events.on('saiu_do_veiculo', () => this.porta());
    events.on('procurado', ({ estrelas }) => {
      if (estrelas > 0) this.bip(880, 0.08, 0.12);
    });
  }

  get ativo(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  private start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    // compressor para tiros em sequência não estourarem
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    const n = ctx.sampleRate * 1.5;
    this.ruido = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.ruido.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Atualiza quem ouve e os sons contínuos; chamar todo quadro. */
  update(dt: number, ouvinte: Ouvinte, s: SomContinuo, pausado: boolean): void {
    this.ouvinte = ouvinte;
    const ctx = this.ctx;
    if (!ctx) return;
    this.t += dt;
    const now = ctx.currentTime;
    this.master.gain.setTargetAtTime(pausado ? 0 : this.volume, now, 0.05);

    // motor: duas ondas dente-de-serra desafinadas, filtro abre com a carga
    if (s.motor) {
      if (!this.motor) {
        const osc = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc2.type = 'square';
        const filtro = ctx.createBiquadFilter();
        filtro.type = 'lowpass';
        filtro.Q.value = 2;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(filtro);
        osc2.connect(filtro);
        filtro.connect(gain).connect(this.master);
        osc.start();
        osc2.start();
        this.motor = { osc, osc2, filtro, gain };
      }
      const f = 38 + s.motor.rpm * 120;
      this.motor.osc.frequency.setTargetAtTime(f, now, 0.06);
      this.motor.osc2.frequency.setTargetAtTime(f * 0.502, now, 0.06);
      this.motor.filtro.frequency.setTargetAtTime(280 + s.motor.carga * 900 + s.motor.rpm * 500, now, 0.08);
      this.motor.gain.gain.setTargetAtTime(0.05 + s.motor.carga * 0.05, now, 0.1);
    } else if (this.motor) {
      const m = this.motor;
      m.gain.gain.setTargetAtTime(0, now, 0.15);
      m.osc.stop(now + 0.8);
      m.osc2.stop(now + 0.8);
      this.motor = null;
    }

    // sirene: "uóu-uóu" brasileira, volume pela distância
    if (s.sirene !== null && s.sirene < 260) {
      if (!this.sirene) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const pan = ctx.createStereoPanner();
        osc.connect(gain).connect(pan).connect(this.master);
        osc.start();
        this.sirene = { osc, gain, pan };
      }
      const fase = (this.t % 1.6) / 1.6;
      const f = fase < 0.5 ? 650 + fase * 2 * 450 : 1100 - (fase - 0.5) * 2 * 450;
      this.sirene.osc.frequency.setTargetAtTime(f, now, 0.02);
      this.sirene.gain.gain.setTargetAtTime(0.09 * this.atenuacao(s.sirene, 25), now, 0.1);
    } else if (this.sirene) {
      const si = this.sirene;
      si.gain.gain.setTargetAtTime(0, now, 0.2);
      si.osc.stop(now + 1);
      this.sirene = null;
    }

    // alarme do banco/loja: bip-bip agudo
    if (s.alarme) {
      if (!this.alarme) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = 1400;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(gain).connect(this.master);
        osc.start();
        this.alarme = { osc, gain };
      }
      this.alarme.gain.gain.setTargetAtTime(this.t % 0.5 < 0.25 ? 0.035 : 0, now, 0.005);
    } else if (this.alarme) {
      this.alarme.gain.gain.setTargetAtTime(0, now, 0.05);
      this.alarme.osc.stop(now + 0.3);
      this.alarme = null;
    }
  }

  private atenuacao(d: number, ref: number): number {
    return Math.min(1, ref / Math.max(ref, d));
  }

  /** Volume e lado (−1 esquerda, 1 direita) de um som em (x, z). */
  private espacial(x: number, y: number, z: number, ref: number): { vol: number; pan: number } {
    const o = this.ouvinte;
    const dx = x - o.x, dy = y - o.y, dz = z - o.z;
    const d = Math.hypot(dx, dy, dz);
    // direita da câmera: (cos yaw, −sin yaw)
    const pan = d > 0.5 ? (dx * Math.cos(o.yaw) - dz * Math.sin(o.yaw)) / d : 0;
    return { vol: this.atenuacao(d, ref), pan: Math.max(-1, Math.min(1, pan)) * 0.8 };
  }

  private ruidoCurto(dur: number, freq: number, vol: number, pan: number, tipo: BiquadFilterType = 'lowpass', atraso = 0): void {
    const ctx = this.ctx;
    if (!ctx || vol < 0.003) return;
    const t0 = ctx.currentTime + atraso;
    const src = ctx.createBufferSource();
    src.buffer = this.ruido;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = tipo;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.sfx);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.05);
  }

  private tom(freq: number, dur: number, vol: number, tipo: OscillatorType, atraso = 0, freqFim?: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + atraso;
    const o = ctx.createOscillator();
    o.type = tipo;
    o.frequency.setValueAtTime(freq, t0);
    if (freqFim) o.frequency.exponentialRampToValueAtTime(freqFim, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    o.connect(g).connect(this.sfx);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  private bip(freq: number, dur: number, vol: number): void {
    this.tom(freq, dur, vol, 'sine');
    this.tom(freq * 1.5, dur, vol * 0.7, 'sine', dur * 1.1);
  }

  tiro(arma: string, x: number, y: number, z: number): void {
    if (arma === 'soco') {
      const { vol, pan } = this.espacial(x, y, z, 4);
      this.ruidoCurto(0.08, 400, 0.4 * vol, pan);
      return;
    }
    const { vol, pan } = this.espacial(x, y, z, 12);
    const forte = arma === 'escopeta' ? 1.3 : arma === 'fuzil' ? 1 : 0.85;
    // estalo + corpo grave + cauda (eco da rua)
    this.ruidoCurto(0.06, 5000, 0.9 * vol * forte, pan, 'highpass');
    this.ruidoCurto(arma === 'escopeta' ? 0.35 : 0.2, arma === 'escopeta' ? 900 : 1400, 1.0 * vol * forte, pan);
    this.ruidoCurto(0.6, 500, 0.18 * vol * forte, pan, 'lowpass', 0.05);
    if (this.ctx) this.tom(arma === 'escopeta' ? 90 : 140, 0.12, 0.5 * vol * forte, 'sine', 0, 40);
  }

  buzina(x: number, y: number, z: number): void {
    const { vol } = this.espacial(x, y, z, 10);
    if (vol < 0.05) return;
    this.tom(415, 0.45, 0.08 * vol, 'square');
    this.tom(523, 0.45, 0.06 * vol, 'square');
  }

  batida(x: number, y: number, z: number, forca: number): void {
    const { vol, pan } = this.espacial(x, y, z, 10);
    this.ruidoCurto(0.4, 1200, 0.9 * vol * forca, pan);
    this.ruidoCurto(0.25, 3500, 0.3 * vol * forca, pan, 'bandpass', 0.03);
    this.tom(70, 0.25, 0.5 * vol * forca, 'sine', 0, 35);
  }

  dinheiro(): void {
    this.tom(1318, 0.12, 0.12, 'triangle');
    this.tom(1760, 0.25, 0.12, 'triangle', 0.08);
  }

  porta(): void {
    this.ruidoCurto(0.12, 700, 0.3, 0);
    this.tom(110, 0.08, 0.2, 'sine', 0.02);
  }
}
