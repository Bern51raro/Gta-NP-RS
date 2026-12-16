import * as THREE from 'three';
import { events } from '../core/events';
import type { Autor, Target } from '../combat/combat';
import type { EdgeSample, RoadGraph } from './roadGraph';
import { Route } from './route';
import { createPedestrianModel, loadPedestrianTemplate, type PedClip, type PedestrianModel } from './pedestrianModel';

const WALK_ANIM = 1.4; // m/s do ciclo de caminhada do modelo
const RUN_ANIM = 4.6; // m/s do ciclo de corrida
const SIDEWALK_LIFT = 0.25; // calçada acima do eixo da rua

/** Um carro que pode atropelar ou assustar pedestres. */
export interface Threat {
  x: number;
  z: number;
  /** Direção do carro (unitária) e velocidade (m/s, + para frente) */
  dx: number;
  dz: number;
  speed: number;
  meiaLargura: number;
  meioComprimento: number;
  /** Atropelar com este carro conta para o jogador */
  jogador: boolean;
}

type Estado = 'andando' | 'parado' | 'fugindo' | 'caido';

export class Pedestrian implements Target {
  readonly tipo = 'civil' as const;
  altura = 1.75;
  raio = 0.32;
  vida = 100;
  estado: Estado = 'andando';
  readonly pos = new THREE.Vector3();
  yaw = 0;
  private velAndar: number;
  private speed = 0;
  private timer = 0;
  private proximaParada: number;
  private lado: number;
  private readonly fallVel = new THREE.Vector3();
  private fallT = 0;
  private readonly sample: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private readonly weights: Record<PedClip, number> = { Idle: 0, Walk: 1, Run: 0, Aim: 0, Rendido: 0 };

  constructor(
    readonly model: PedestrianModel,
    readonly route: Route,
    private readonly rnd: () => number,
  ) {
    this.velAndar = 1.15 + rnd() * 0.45;
    this.proximaParada = 15 + rnd() * 40;
    this.lado = 0.4 + rnd() * 0.5; // onde na calçada (0 = meio-fio, 1 = muro)
    this.place(1);
    this.model.object.position.copy(this.pos);
  }

  /** Deslocamento lateral até a calçada da direita. */
  private offset(): number {
    const r = this.route.g.edges[this.route.edge].rua;
    if (r.pedestre || r.calcada <= 0) return 0.6;
    return r.largura / 2 + r.calcada * this.lado;
  }

  private place(dt: number): void {
    const p = this.route.lanePoint(this.offset(), this.sample, 4);
    const r = this.route.g.edges[this.route.edge].rua;
    const y = p.y + (r.calcada > 0 ? SIDEWALK_LIFT : 0.1);
    const nx = p.x, nz = p.z;
    const dx = nx - this.pos.x, dz = nz - this.pos.z;
    if (Math.hypot(dx, dz) > 0.02) {
      const want = Math.atan2(dx, dz);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 8);
    }
    this.pos.set(nx, y, nz);
  }

  /** Começa a correr para longe de um ponto. */
  flee(fromX: number, fromZ: number, seconds = 7): void {
    if (this.estado === 'caido') return;
    // se o perigo está à frente, dá meia-volta
    const ahead = (fromX - this.pos.x) * Math.sin(this.yaw) + (fromZ - this.pos.z) * Math.cos(this.yaw);
    if (this.estado !== 'fugindo' && ahead > 0) this.route.turnAround();
    this.estado = 'fugindo';
    this.timer = seconds + this.rnd() * 3;
  }

  get vivo(): boolean {
    return this.estado !== 'caido';
  }

  ferir(dano: number, de: THREE.Vector3, autor: Autor): void {
    if (!this.vivo) return;
    this.vida -= dano;
    const morreu = this.vida <= 0;
    if (morreu) {
      const dx = this.pos.x - de.x, dz = this.pos.z - de.z;
      const l = Math.hypot(dx, dz) || 1;
      this.fall(dx / l, dz / l, 1.5);
    } else this.flee(de.x, de.z, 10);
    events.emit('pessoa_ferida', { x: this.pos.x, y: this.pos.y, z: this.pos.z, tipo: 'civil', morreu, autor });
  }

  /** Cai para trás na direção (dx, dz), empurrado com a velocidade v. */
  private fall(dx: number, dz: number, v: number): void {
    this.estado = 'caido';
    this.vida = 0;
    this.fallT = 0;
    this.fallVel.set(dx * v, 0, dz * v);
    this.yaw = Math.atan2(-dx, -dz);
    this.timer = 30;
    this.model.mixer.stopAllAction();
  }

  knockDown(t: Threat): void {
    this.estado = 'caido';
    this.vida = 0;
    this.fallT = 0;
    // jogado na direção do carro, um pouco para o lado
    const side = (this.pos.x - t.x) * -t.dz + (this.pos.z - t.z) * t.dx;
    const v = Math.abs(t.speed);
    this.fallVel.set(t.dx * v * 0.7 - t.dz * Math.sign(side) * v * 0.2, 0, t.dz * v * 0.7 + t.dx * Math.sign(side) * v * 0.2);
    this.yaw = Math.atan2(-t.dx, -t.dz); // cai de costas para o carro
    this.timer = 25;
    this.model.mixer.stopAllAction();
  }

  /** Devolve false quando o pedestre deve sumir. */
  update(dt: number, groundAt: (x: number, z: number) => number): boolean {
    if (this.estado === 'caido') {
      this.fallT += dt;
      this.timer -= dt;
      this.pos.addScaledVector(this.fallVel, dt);
      this.fallVel.multiplyScalar(Math.exp(-dt * 3));
      this.pos.y = groundAt(this.pos.x, this.pos.z) + 0.05;
      return this.timer > 0;
    }
    this.timer -= dt;
    let alvo = this.velAndar;
    if (this.estado === 'fugindo') {
      alvo = 4.4 + (this.velAndar - 1.15) * 2;
      if (this.timer <= 0) this.estado = 'andando';
    } else if (this.estado === 'parado') {
      alvo = 0;
      if (this.timer <= 0) this.estado = 'andando';
    } else {
      this.proximaParada -= dt;
      if (this.proximaParada <= 0) {
        this.estado = 'parado';
        this.timer = 2 + this.rnd() * 6;
        this.proximaParada = 20 + this.rnd() * 50;
      }
    }
    this.speed += THREE.MathUtils.clamp(alvo - this.speed, -6 * dt, 4 * dt);
    if (!this.route.advance(this.speed * dt)) return false;
    this.place(dt);
    return true;
  }

  syncVisual(dt: number): void {
    const o = this.model.object;
    if (this.estado === 'caido') {
      o.position.copy(this.pos);
      o.rotation.set(0, this.yaw, 0);
      // tomba para trás em 0,35 s
      const k = Math.min(1, this.fallT / 0.35);
      o.rotateX(-Math.PI / 2 * k * k);
      return;
    }
    // suaviza a posição (as esquinas e a troca de calçada dão pequenos saltos)
    o.position.lerp(this.pos, Math.min(1, dt * 12));
    o.rotation.set(0, this.yaw, 0);
    const s = this.speed;
    let target: Record<PedClip, number>;
    if (s < 0.15) target = { Idle: 1, Walk: 0, Run: 0, Aim: 0, Rendido: 0 };
    else if (s < 2.2) target = { Idle: 0, Walk: 1, Run: 0, Aim: 0, Rendido: 0 };
    else target = { Idle: 0, Walk: 0, Run: 1, Aim: 0, Rendido: 0 };
    const k = 1 - Math.exp(-8 * dt);
    const a = this.model.actions;
    for (const c of ['Idle', 'Walk', 'Run', 'Aim', 'Rendido'] as PedClip[]) {
      this.weights[c] += (target[c] - this.weights[c]) * k;
      a[c].setEffectiveWeight(this.weights[c]);
    }
    a.Walk.timeScale = THREE.MathUtils.clamp(s / WALK_ANIM, 0.5, 1.6);
    a.Run.timeScale = THREE.MathUtils.clamp(s / RUN_ANIM, 0.6, 1.4);
    this.model.mixer.update(dt);
  }
}

export interface PedestrianOptions {
  maximo: number;
  raio: number;
}

/**
 * Pedestres nas calçadas: andam, param, atravessam nas esquinas, fogem de
 * carro em alta velocidade e caem quando atropelados.
 */
export class PedestrianSystem {
  readonly peds: Pedestrian[] = [];
  private seed = 24681357;
  private iniciado = false;
  private readonly tmp: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };

  constructor(
    private readonly scene: THREE.Scene,
    readonly graph: RoadGraph,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly opt: PedestrianOptions = { maximo: 34, raio: 130 },
  ) {}

  private rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);

  static preload(): Promise<void> {
    return loadPedestrianTemplate();
  }

  private add(edge: number, s: number): Pedestrian {
    const ped = new Pedestrian(createPedestrianModel(this.rnd), new Route(this.graph, edge, s, this.rnd), this.rnd);
    this.scene.add(ped.model.object);
    this.peds.push(ped);
    return ped;
  }

  private spawn(focus: THREE.Vector3, minDist: number): void {
    const g = this.graph;
    const cands = g.edgesNear(focus.x, focus.z, this.opt.raio);
    for (let t = 0; t < 10 && cands.length; t++) {
      const edge = cands[Math.floor(this.rnd() * cands.length)];
      const e = g.edges[edge];
      const s = this.rnd() * e.comprimento;
      g.sample(edge, s, this.tmp);
      const d = Math.hypot(this.tmp.x - focus.x, this.tmp.z - focus.z);
      if (d < minDist || d > this.opt.raio) continue;
      this.add(edge, s);
      return;
    }
  }

  /** Coloca um pedestre (o motorista que desceu do carro) correndo para longe de um ponto. */
  spawnFleeing(x: number, z: number, fromX: number, fromZ: number): void {
    const n = this.graph.nearest(x, z, 30);
    if (!n) return;
    const ped = this.add(n.edge, n.s);
    ped.pos.set(x, ped.pos.y, z);
    ped.model.object.position.copy(ped.pos);
    ped.flee(fromX, fromZ, 10);
  }

  /** Assusta quem está perto de um ponto (batida, atropelamento, tiro). */
  panic(x: number, z: number, raio: number): void {
    for (const p of this.peds) if (Math.hypot(p.pos.x - x, p.pos.z - z) < raio) p.flee(x, z);
  }

  remove(p: Pedestrian): void {
    const i = this.peds.indexOf(p);
    if (i >= 0) this.peds.splice(i, 1);
    this.scene.remove(p.model.object);
    p.model.material.dispose();
  }

  fixedUpdate(dt: number, focus: THREE.Vector3, threats: readonly Threat[]): void {
    if (this.peds.length < this.opt.maximo) {
      const n = this.iniciado ? 1 : this.opt.maximo;
      for (let k = 0; k < n; k++) this.spawn(focus, this.iniciado ? 70 : 8);
      this.iniciado = true;
    }
    for (const p of [...this.peds]) {
      if (p.estado !== 'caido') {
        for (const t of threats) {
          const v = Math.abs(t.speed);
          if (v < 1) continue;
          // posição do pedestre no sistema do carro
          const rx = p.pos.x - t.x, rz = p.pos.z - t.z;
          const fwd = rx * t.dx + rz * t.dz;
          const lat = rx * -t.dz + rz * t.dx;
          if (Math.abs(lat) < t.meiaLargura + 0.3 && Math.abs(fwd) < t.meioComprimento + 0.3 && v > 3) {
            p.knockDown(t);
            this.panic(p.pos.x, p.pos.z, 25);
            if (t.jogador) events.emit('pedestre_atropelado', { x: p.pos.x, y: p.pos.y, z: p.pos.z });
            break;
          }
          // vindo rápido na direção dele: foge
          const sentido = Math.sign(t.speed);
          if (v > 7 && fwd * sentido > 0 && fwd * sentido < 6 + v * 1.2 && Math.abs(lat) < 4) p.flee(t.x, t.z, 5);
        }
      }
      const vivo = p.update(dt, this.groundAt);
      if (!vivo || p.pos.distanceTo(focus) > this.opt.raio + 30) this.remove(p);
    }
  }

  syncVisual(dt: number, camera: THREE.Vector3): void {
    for (const p of this.peds) {
      // longe da câmera, anima com menos frequência para poupar CPU
      p.syncVisual(dt);
      p.model.object.visible = p.pos.distanceToSquared(camera) < 160 * 160;
    }
  }
}
