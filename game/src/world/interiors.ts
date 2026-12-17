import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import { loadGLTF } from '../core/assets';
import { events } from '../core/events';
import type { Autor, Target } from '../combat/combat';
import { rayCapsule } from '../combat/combat';
import type { CityData, Poi } from './cityData';
import type { RoadGraph, EdgeSample } from '../ai/roadGraph';
import { createPedestrianModel, type PedClip, type PedestrianModel } from '../ai/pedestrianModel';

export type TipoInterior = 'loja' | 'banco' | 'armas';

/** Um endereço com porta: banco, mercado, posto ou farmácia com nome real. */
export interface Local {
  nome: string;
  tipo: TipoInterior;
  categoria: string;
  /** Marcador na calçada, em frente ao prédio */
  porta: THREE.Vector3;
  /** Para onde o jogador olha ao sair (rad) */
  yawSaida: number;
  /** Valor do caixa (min, max) */
  valor: [number, number];
  /** Tempo (s de jogo) até poder ser assaltado de novo */
  fechadoAte: number;
  marcador: THREE.Object3D;
}

const ARQUIVO: Record<TipoInterior, string> = { loja: 'models/interiores/loja.glb', banco: 'models/interiores/banco.glb', armas: 'models/interiores/armaria.glb' };
/** Os interiores ficam longe do mapa (como nos GTA), um de cada tipo. */
const ORIGEM: Record<TipoInterior, THREE.Vector3> = { loja: new THREE.Vector3(4000, 0, 4000), banco: new THREE.Vector3(4060, 0, 4000), armas: new THREE.Vector3(4120, 0, 4000) };
const VALORES: Record<string, [number, number]> = { banco: [2500, 4500], posto: [400, 900], mercado: [500, 1100], farmacia: [300, 700] };
const TEMPO_RENDER: Record<TipoInterior, number> = { loja: 3.5, banco: 5, armas: 4 };
const RECARGA_LOCAL = 300; // s até poder assaltar o mesmo lugar de novo
const VALOR_COFRE: [number, number] = [9000, 16000];
const TEMPO_COFRE = 8;

interface Instancia {
  root: THREE.Object3D;
  entrada: THREE.Vector3;
  saida: THREE.Vector3;
  atendentes: { pos: THREE.Vector3; yaw: number }[];
  dinheiro: THREE.Vector3[];
  cofre?: THREE.Vector3;
  cofreDinheiro?: THREE.Vector3;
  cofrePorta?: THREE.Object3D;
  /** Loja de armas: onde o cliente fica para comprar */
  balcao?: THREE.Vector3;
  luzes: THREE.Vector3[];
  marcadorSaida: THREE.Object3D;
}

class Clerk implements Target {
  readonly tipo = 'civil' as const;
  altura = 1.75;
  raio = 0.32;
  vida = 80;
  rendido = 0;
  morto = false;
  private t = 0;
  private readonly w: Record<PedClip, number> = { Idle: 1, Walk: 0, Run: 0, Aim: 0, Rendido: 0 };
  onFerido: (morreu: boolean, autor: Autor) => void = () => {};
  constructor(
    readonly model: PedestrianModel,
    readonly pos: THREE.Vector3,
    readonly yaw: number,
  ) {
    model.object.position.copy(pos);
    model.object.rotation.y = yaw;
  }
  get vivo(): boolean {
    return !this.morto;
  }
  ferir(dano: number, _de: THREE.Vector3, autor: Autor): void {
    if (this.morto) return;
    this.vida -= dano;
    if (this.vida <= 0) {
      this.morto = true;
      this.model.mixer.stopAllAction();
    }
    this.onFerido(this.morto, autor);
  }
  update(dt: number): void {
    if (this.morto) {
      this.t = Math.min(1, this.t + dt / 0.35);
      this.model.object.rotation.set(0, this.yaw, 0);
      this.model.object.rotateX((-Math.PI / 2) * this.t * this.t);
      return;
    }
    const alvo: Record<PedClip, number> = { Idle: this.rendido > 0 ? 0 : 1, Walk: 0, Run: 0, Aim: 0, Rendido: this.rendido > 0 ? 1 : 0 };
    const k = 1 - Math.exp(-8 * dt);
    for (const c of Object.keys(alvo) as PedClip[]) {
      this.w[c] += (alvo[c] - this.w[c]) * k;
      this.model.actions[c].setEffectiveWeight(this.w[c]);
    }
    this.model.mixer.update(dt);
  }
}

export interface InteriorContext {
  /** Pés do jogador */
  pos: THREE.Vector3;
  aPe: boolean;
  /** Jogador mirando com arma de fogo: origem e direção da mira */
  mira: { origem: THREE.Vector3; dir: THREE.Vector3 } | null;
  /** F apertado agora / segurado */
  interagir: boolean;
  segurando: boolean;
  tempo: number;
  /** Tem arma de fogo na mão */
  armado: boolean;
}

export interface InteriorEvents {
  /** Teleporta o jogador (pés) e vira para yaw */
  teleport: (pos: THREE.Vector3, yaw: number) => void;
  /** Alarme: crime de assalto (loja ou banco) com a porta como ponto de busca */
  alarme: (tipo: TipoInterior, porta: THREE.Vector3) => void;
  /** Mata ou fere atendente */
  atendenteFerido: (morreu: boolean, autor: Autor, porta: THREE.Vector3) => void;
  /** Loja de armas: o jogador pediu para ver as armas no balcão */
  comprar?: (local: Local) => void;
}

/**
 * Lojas, postos e bancos com porta. Entrar leva o jogador para o interior
 * (um por tipo, longe do mapa) e lá dentro dá para render o caixa.
 */
export class Interiors {
  readonly locais: Local[] = [];
  private readonly inst = new Map<TipoInterior, Instancia>();
  atual: Local | null = null;
  private clerks: Clerk[] = [];
  private pickups: { obj: THREE.Object3D; valor: number; motivo: string }[] = [];
  /** 0..1 enquanto rende o caixa */
  intimidacao = 0;
  cofre = 0;
  private semMirar = 0;
  private assalto: 'nenhum' | 'rendendo' | 'pago' | 'alarme' = 'nenhum';
  private cofreAberto = false;
  private portaAng = 0;
  private readonly luzes: THREE.PointLight[] = [];
  private seed = 4242;
  prompt = '';

  constructor(
    private readonly physics: Physics,
    private readonly scene: THREE.Scene,
    private readonly ev: InteriorEvents,
  ) {
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xfff2dd, 0, 14, 1.5);
      this.luzes.push(l);
      scene.add(l);
    }
  }

  private rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);

  /** Carrega os interiores e cria as portas a partir dos pontos de interesse do mapa. */
  async load(city: CityData, ruas: RoadGraph, armarias: { nome: string; x: number; z: number }[] = []): Promise<void> {
    for (const tipo of ['loja', 'banco', 'armas'] as TipoInterior[]) await this.loadInstance(tipo);
    const s: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
    const usados: Poi[] = [];
    const lista: Poi[] = [...city.pois, ...armarias.map((a) => ({ ...a, tipo: 'armas' }) as unknown as Poi)];
    for (const p of lista) {
      const categoria = p.tipo;
      if (!(categoria in VALORES) && categoria !== 'armas') continue;
      if (Math.hypot(p.x, p.z) > 1100) continue; // fora do centro jogável
      if (usados.some((u) => Math.hypot(u.x - p.x, u.z - p.z) < 12)) continue;
      const n = ruas.nearest(p.x, p.z, 60);
      if (!n) continue;
      const e = ruas.edges[n.edge];
      ruas.sample(n.edge, n.s, s);
      // de que lado da rua está o prédio
      const lado = Math.sign((p.x - s.x) * -s.dz + (p.z - s.z) * s.dx) || 1;
      const off = e.rua.largura / 2 + Math.max(1.2, e.rua.calcada * 0.7);
      const nx = -s.dz * lado, nz = s.dx * lado; // normal para o lado do prédio
      const porta = new THREE.Vector3(s.x + nx * off, s.y + 0.25, s.z + nz * off);
      const tipo: TipoInterior = categoria === 'banco' ? 'banco' : categoria === 'armas' ? 'armas' : 'loja';
      const local: Local = {
        nome: p.nome,
        tipo,
        categoria,
        porta,
        yawSaida: Math.atan2(-nx, -nz),
        valor: VALORES[categoria] ?? [0, 0],
        fechadoAte: 0,
        marcador: this.makeMarker(p.nome, tipo === 'banco' ? 0x3fbf6f : tipo === 'armas' ? 0xe0453a : 0xf2c230),
      };
      local.marcador.position.copy(porta);
      this.scene.add(local.marcador);
      this.locais.push(local);
      usados.push(p);
    }
  }

  private async loadInstance(tipo: TipoInterior): Promise<void> {
    const gltf = await loadGLTF(ARQUIVO[tipo]);
    const root = gltf.scene.clone(true);
    root.position.copy(ORIGEM[tipo]);
    root.updateMatrixWorld(true);
    const pt = (n: string) => {
      const o = root.getObjectByName(n);
      return o ? o.getWorldPosition(new THREE.Vector3()) : null;
    };
    const atendentes: Instancia['atendentes'] = [];
    const dinheiro: THREE.Vector3[] = [];
    for (const nome of ['atendente', 'atendente_1', 'atendente_2', 'atendente_3']) {
      const p = pt(nome);
      if (p) atendentes.push({ pos: p, yaw: 0 }); // olham para a porta (+Z)
    }
    for (const nome of ['dinheiro', 'dinheiro_1', 'dinheiro_2', 'dinheiro_3']) {
      const p = pt(nome);
      if (p) dinheiro.push(p);
    }
    const luzes: THREE.Vector3[] = [];
    for (let i = 1; i <= 4; i++) {
      const p = pt(`luz_${i}`);
      if (p) luzes.push(p);
    }
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // o teto não faz sombra: o sol entra como uma claraboia
      m.castShadow = false;
      m.receiveShadow = true;
    });
    this.scene.add(root);
    // colisão do interior (menos a porta do cofre, que abre)
    const pos: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh.name.startsWith('cofre_porta') || mesh.parent?.name === 'cofre_porta') return;
      const g = mesh.geometry;
      const p = g.getAttribute('position');
      const base = pos.length / 3;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        pos.push(v.x, v.y, v.z);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
      else for (let i = 0; i < p.count; i++) idx.push(base + i);
    });
    const R = this.physics.rapier;
    this.physics.world.createCollider(R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx)));
    const saida = pt('saida')!;
    const marcadorSaida = this.makeMarker('Sair', 0xffffff);
    marcadorSaida.position.copy(saida);
    this.scene.add(marcadorSaida);
    this.inst.set(tipo, {
      root,
      entrada: pt('entrada')!,
      saida,
      atendentes,
      dinheiro,
      cofre: pt('cofre') ?? undefined,
      cofreDinheiro: pt('cofre_dinheiro') ?? undefined,
      cofrePorta: root.getObjectByName('cofre_porta') ?? undefined,
      balcao: pt('balcao') ?? undefined,
      luzes,
      marcadorSaida,
    });
  }

  private makeMarker(nome: string, cor: number): THREE.Object3D {
    const g = new THREE.Group();
    const cil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 0.6, 1.1, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: cor, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
    );
    cil.position.y = 0.55;
    g.add(cil);
    // nome do lugar, visível de perto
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

  targets(): Target[] {
    return this.clerks;
  }

  get dentro(): boolean {
    return this.atual !== null;
  }

  private enter(l: Local): void {
    const it = this.inst.get(l.tipo)!;
    this.atual = l;
    this.assalto = 'nenhum';
    this.intimidacao = 0;
    this.cofre = 0;
    this.cofreAberto = false;
    this.portaAng = 0;
    if (it.cofrePorta) it.cofrePorta.rotation.y = 0;
    for (const p of this.pickups) this.scene.remove(p.obj);
    this.pickups = [];
    // atendentes (recriados a cada visita)
    for (const c of this.clerks) this.scene.remove(c.model.object);
    this.clerks = it.atendentes.map((a) => {
      const m = createPedestrianModel(this.rnd);
      this.scene.add(m.object);
      const c = new Clerk(m, a.pos, a.yaw);
      c.onFerido = (morreu, autor) => {
        if (this.assalto !== 'pago') this.assalto = 'alarme';
        this.ev.atendenteFerido(morreu, autor, l.porta);
      };
      return c;
    });
    it.luzes.slice(0, 3).forEach((p, i) => {
      this.luzes[i].position.copy(p);
      this.luzes[i].intensity = 14;
    });
    this.ev.teleport(it.entrada, Math.PI);
  }

  private exit(): void {
    const l = this.atual!;
    for (const c of this.clerks) this.scene.remove(c.model.object);
    this.clerks = [];
    for (const p of this.pickups) this.scene.remove(p.obj);
    this.pickups = [];
    for (const luz of this.luzes) luz.intensity = 0;
    this.atual = null;
    this.ev.teleport(l.porta.clone().addScaledVector(new THREE.Vector3(Math.sin(l.yawSaida), 0, Math.cos(l.yawSaida)), 1.2), l.yawSaida);
  }

  /** Sai sem teleportar (jogador morreu ou foi preso lá dentro). */
  reset(tempo: number): void {
    if (!this.atual) return;
    for (const c of this.clerks) this.scene.remove(c.model.object);
    this.clerks = [];
    for (const p of this.pickups) this.scene.remove(p.obj);
    this.pickups = [];
    for (const luz of this.luzes) luz.intensity = 0;
    if (this.assalto !== 'nenhum') this.atual.fechadoAte = tempo + RECARGA_LOCAL;
    this.atual = null;
  }

  /** O alarme da loja ou do banco está tocando. */
  get alarmeTocando(): boolean {
    return !!this.atual && (this.assalto === 'alarme' || this.assalto === 'pago');
  }

  /** Progresso do assalto em andamento (0..1), ou -1. */
  get progresso(): number {
    if (this.assalto === 'rendendo') return this.intimidacao;
    if (this.cofre > 0 && !this.cofreAberto) return this.cofre;
    return -1;
  }

  private spawnCash(at: THREE.Vector3, valor: number, motivo: string): void {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f9a5a, roughness: 0.7, emissive: 0x1a3a10 });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.08), mat);
      b.position.set((i - 1) * 0.05, i * 0.05, (i % 2) * 0.03);
      g.add(b);
    }
    g.position.copy(at);
    this.scene.add(g);
    this.pickups.push({ obj: g, valor, motivo });
  }

  private alarme(): void {
    const l = this.atual!;
    l.fechadoAte = Infinity; // fecha até o jogador sair (conta a partir da saída)
    this.ev.alarme(l.tipo, l.porta);
  }

  /** Passo fixo. Devolve o dinheiro pego neste passo. */
  fixedUpdate(dt: number, ctx: InteriorContext): number {
    this.prompt = '';
    let ganho = 0;
    if (!this.atual) {
      if (!ctx.aPe) return 0;
      for (const l of this.locais) {
        if (Math.hypot(l.porta.x - ctx.pos.x, l.porta.z - ctx.pos.z) > 1.3 || Math.abs(l.porta.y - ctx.pos.y) > 2.5) continue;
        this.prompt = `F entrar: ${l.nome}`;
        if (ctx.interagir) this.enter(l);
        break;
      }
      return 0;
    }
    const l = this.atual;
    const it = this.inst.get(l.tipo)!;
    if (ctx.pos.distanceTo(it.saida) < 1.2) {
      this.prompt = 'F sair';
      if (ctx.interagir) {
        if (this.assalto !== 'nenhum') l.fechadoAte = ctx.tempo + RECARGA_LOCAL;
        this.exit();
        return 0;
      }
    }
    // loja de armas: não se assalta, se compra (matar o vendedor ainda chama a polícia)
    if (l.tipo === 'armas') {
      const vendedor = this.clerks[0];
      if (ctx.mira && vendedor?.vivo) vendedor.rendido = 1;
      if (it.balcao && ctx.pos.distanceTo(it.balcao) < 1.6) {
        if (vendedor?.vivo) {
          this.prompt = 'F ver as armas';
          if (ctx.interagir) this.ev.comprar?.(l);
        } else this.prompt = 'Não tem ninguém para atender';
      } else if (!this.prompt) this.prompt = vendedor?.vivo ? 'Vá até o balcão para comprar' : '';
      return 0;
    }
    // render o caixa
    const pode = l.fechadoAte <= ctx.tempo && this.assalto !== 'alarme' && this.assalto !== 'pago';
    let mirandoAtendente = false;
    if (ctx.mira) {
      for (const c of this.clerks) {
        if (!c.vivo) continue;
        // mira "generosa": basta apontar perto do caixa (o vidro e o balcão atrapalham)
        const t = rayCapsule(ctx.mira.origem, ctx.mira.dir, c.pos, c.altura + 0.3, c.raio + 0.7, 18);
        if (t !== null) {
          mirandoAtendente = true;
          c.rendido = 1;
        }
      }
    }
    if (pode && mirandoAtendente) {
      this.assalto = 'rendendo';
      this.semMirar = 0;
      this.intimidacao = Math.min(1, this.intimidacao + dt / TEMPO_RENDER[l.tipo]);
      if (this.intimidacao >= 1) {
        this.assalto = 'pago';
        const [a, b] = l.valor;
        const pontos = l.tipo === 'banco' ? it.dinheiro : it.dinheiro.slice(0, 1);
        for (const p of pontos) this.spawnCash(p, Math.round((a + this.rnd() * (b - a)) / pontos.length / 10) * 10, `Assalto: ${l.nome}`);
        this.alarme();
      }
    } else if (this.assalto === 'rendendo') {
      // tirou a mira: o medo passa devagar (sem disparar o alarme)
      this.semMirar += dt;
      this.intimidacao = Math.max(0, this.intimidacao - dt * 0.15);
      if (this.semMirar > 6 && this.intimidacao <= 0) this.assalto = 'nenhum';
    }
    if (this.assalto === 'rendendo') this.prompt = this.semMirar > 0.3 ? 'Mire de novo no caixa!' : 'Continue mirando no caixa…';
    else if (this.assalto === 'pago' && this.pickups.length) this.prompt = 'Pegue o dinheiro no balcão!';
    else if (this.assalto === 'nenhum' && l.fechadoAte > ctx.tempo) this.prompt = 'Já foi assaltado. Volte mais tarde.';
    else if (this.assalto === 'nenhum' && !ctx.mira && this.clerks.length) this.prompt = ctx.armado ? 'Mire no caixa (botão direito) para assaltar' : 'Você precisa de uma arma para assaltar';

    // cofre do banco
    if (l.tipo === 'banco' && it.cofre && (this.assalto === 'pago' || this.assalto === 'alarme') && !this.cofreAberto) {
      if (ctx.pos.distanceTo(it.cofre) < 1.6) {
        if (ctx.segurando) this.cofre = Math.min(1, this.cofre + dt / TEMPO_COFRE);
        this.prompt = `Segure F para abrir o cofre (${Math.round(this.cofre * 100)}%)`;
        if (this.cofre >= 1) {
          this.cofreAberto = true;
          const [a, b] = VALOR_COFRE;
          if (it.cofreDinheiro) this.spawnCash(it.cofreDinheiro, Math.round((a + this.rnd() * (b - a)) / 10) * 10, `Cofre: ${l.nome}`);
        }
      }
    }
    if (this.cofreAberto && it.cofrePorta && this.portaAng < 1.75) {
      this.portaAng = Math.min(1.75, this.portaAng + dt * 0.6);
      it.cofrePorta.rotation.y = -this.portaAng;
    }

    // pegar o dinheiro
    for (const p of [...this.pickups]) {
      p.obj.rotation.y += dt * 2;
      if (Math.hypot(p.obj.position.x - ctx.pos.x, p.obj.position.z - ctx.pos.z) < 1.3) {
        ganho += p.valor;
        events.emit('dinheiro', { valor: p.valor, motivo: p.motivo });
        this.scene.remove(p.obj);
        this.pickups.splice(this.pickups.indexOf(p), 1);
      }
    }
    return ganho;
  }

  syncVisual(dt: number, camera: THREE.Vector3): void {
    for (const c of this.clerks) c.update(dt);
    const t = performance.now() / 1000;
    for (const l of this.locais) {
      const d = l.marcador.position.distanceTo(camera);
      l.marcador.visible = d < 140;
      const rot = l.marcador.getObjectByName('rotulo');
      if (rot) rot.visible = d < 45;
      l.marcador.children[0].scale.y = 1 + Math.sin(t * 3) * 0.08;
    }
  }
}
