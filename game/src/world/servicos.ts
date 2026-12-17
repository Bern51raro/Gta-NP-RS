import * as THREE from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import type { Fumaca } from '../effects/fumaca';

/**
 * Oficina (entra com o carro: conserta, pinta e a polícia perde a pista) e
 * esconderijo (salva o jogo e guarda um carro na garagem).
 */
export const PRECO_OFICINA = 300;
const TEMPO_PINTURA = 3;
const CORES = [0xb8bcc2, 0x7a1e22, 0x1d3f8f, 0xe8e8e8, 0x2b2b2b, 0x3f6b4a, 0xd8a420, 0x6b2f8a, 0xc75a1a, 0x2f8a8a];

export interface PontoServico {
  pos: THREE.Vector3;
  marcador: THREE.Object3D;
}

export interface ServicoContexto {
  aPe: boolean;
  pos: THREE.Vector3;
  carro: Vehicle | null;
  interagir: boolean;
  dinheiro: number;
  estrelas: number;
}

export type ResultadoServico =
  | { tipo: 'oficina'; preco: number; estrelas: number }
  | { tipo: 'salvar' }
  | null;

function marcador(nome: string, cor: number, raio = 0.6): THREE.Object3D {
  const g = new THREE.Group();
  const cil = new THREE.Mesh(
    new THREE.CylinderGeometry(raio, raio, 1.1, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: cor, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }),
  );
  cil.position.y = 0.55;
  g.add(cil);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.strokeText(nome, 256, 48);
  ctx.fillStyle = '#fff';
  ctx.fillText(nome, 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  label.scale.set(4, 0.75, 1);
  label.position.y = 2.4;
  label.name = 'rotulo';
  g.add(label);
  return g;
}

export class Servicos {
  oficina: PontoServico | null = null;
  /** Porta do esconderijo (salvar) */
  casa: PontoServico | null = null;
  /** Vaga da garagem do esconderijo */
  garagem: PontoServico | null = null;
  prompt = '';
  /** 0..1 durante a pintura */
  pintando = -1;
  private carroNaOficina: Vehicle | null = null;
  private espera = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly fumaca: Fumaca,
  ) {}

  setOficina(pos: THREE.Vector3): void {
    const m = marcador('Oficina · R$ ' + PRECO_OFICINA, 0x3d8bff, 2.2);
    m.position.copy(pos);
    this.scene.add(m);
    this.oficina = { pos, marcador: m };
  }

  setEsconderijo(porta: THREE.Vector3, garagem: THREE.Vector3): void {
    const a = marcador('Esconderijo', 0xffffff);
    a.position.copy(porta);
    this.scene.add(a);
    this.casa = { pos: porta, marcador: a };
    const b = marcador('Garagem', 0xffffff, 1.8);
    b.position.copy(garagem);
    (b.children[0] as THREE.Mesh).scale.y = 0.15;
    b.children[0].position.y = 0.08;
    this.scene.add(b);
    this.garagem = { pos: garagem, marcador: b };
  }

  /** Algum carro parado na vaga da garagem? */
  carroNaGaragem(carros: Vehicle[]): Vehicle | null {
    if (!this.garagem) return null;
    let best: Vehicle | null = null, bd = 3.5;
    for (const c of carros) {
      const d = Math.hypot(c.position.x - this.garagem.pos.x, c.position.z - this.garagem.pos.z);
      if (d < bd && c.vida > 0) (best = c), (bd = d);
    }
    return best;
  }

  fixedUpdate(dt: number, ctx: ServicoContexto): ResultadoServico {
    this.prompt = '';
    this.espera = Math.max(0, this.espera - dt);
    // ---------- oficina
    const of = this.oficina;
    if (of && this.pintando >= 0 && this.carroNaOficina) {
      const car = this.carroNaOficina;
      this.pintando += dt / TEMPO_PINTURA;
      this.prompt = 'Pintando e consertando…';
      if (Math.random() < 0.6) this.fumaca.emit(car.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 1.6 + Math.random(), (Math.random() - 0.5) * 3)), 0xdfe6ee, 1.2, 0.3, 1.4);
      if (this.pintando >= 1) {
        this.pintando = -1;
        this.carroNaOficina = null;
        this.espera = 6;
        let cor = car.cor;
        while (cor === car.cor) cor = CORES[(Math.random() * CORES.length) | 0];
        car.pintar(cor);
        car.consertar();
        return { tipo: 'oficina', preco: PRECO_OFICINA, estrelas: ctx.estrelas };
      }
      return null;
    }
    if (of && ctx.carro && this.espera <= 0) {
      const d = Math.hypot(ctx.carro.position.x - of.pos.x, ctx.carro.position.z - of.pos.z);
      if (d < 2.6) {
        if (ctx.dinheiro < PRECO_OFICINA) this.prompt = `A oficina cobra R$ ${PRECO_OFICINA}`;
        else if (Math.abs(ctx.carro.physics.forwardSpeed) > 1.5) this.prompt = 'Pare o carro dentro da oficina';
        else {
          this.pintando = 0;
          this.carroNaOficina = ctx.carro;
        }
      }
    }
    // ---------- esconderijo
    if (this.casa && ctx.aPe && ctx.pos.distanceTo(this.casa.pos) < 1.4) {
      this.prompt = ctx.estrelas > 0 ? 'Despiste a polícia antes de entrar' : 'F salvar o jogo e descansar';
      if (ctx.interagir && ctx.estrelas === 0) return { tipo: 'salvar' };
    }
    if (this.garagem && ctx.carro && Math.hypot(ctx.carro.position.x - this.garagem.pos.x, ctx.carro.position.z - this.garagem.pos.z) < 3.5)
      this.prompt = 'Deixe o carro aqui: ele fica guardado na garagem';
    return null;
  }

  /** O carro que está sendo pintado (fica parado). */
  get carroTravado(): Vehicle | null {
    return this.carroNaOficina;
  }

  syncVisual(camera: THREE.Vector3): void {
    const t = performance.now() / 1000;
    for (const p of [this.oficina, this.casa, this.garagem]) {
      if (!p) continue;
      const d = p.marcador.position.distanceTo(camera);
      p.marcador.visible = d < 160;
      const rot = p.marcador.getObjectByName('rotulo');
      if (rot) rot.visible = d < 50;
      if (p !== this.garagem) p.marcador.children[0].scale.y = 1 + Math.sin(t * 3) * 0.08;
    }
  }
}
