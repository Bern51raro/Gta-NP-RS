import * as THREE from 'three';
import type { Collider, RigidBody } from '@dimforge/rapier3d-compat';
import type { Physics } from '../physics/physics';
import { events } from '../core/events';
import { loadCarModel, type CarModel } from '../vehicles/carModel';
import { HATCH, SEDAN, ESPORTIVO, PICAPE, SUV, VAN, CLASSICO, type VehicleSpec } from '../vehicles/specs';

/** Frota do trânsito: [modelo, peso no sorteio] */
const FROTA: [VehicleSpec, number][] = [[HATCH, 30], [SEDAN, 22], [PICAPE, 14], [SUV, 12], [VAN, 7], [CLASSICO, 8], [ESPORTIVO, 4]];
const FROTA_TOTAL = FROTA.reduce((a, [, w]) => a + w, 0);
function sortearModelo(r: number): VehicleSpec {
  let x = r * FROTA_TOTAL;
  for (const [s, w] of FROTA) if ((x -= w) < 0) return s;
  return HATCH;
}
import type { EdgeSample, RoadGraph } from './roadGraph';
import { Route } from './route';

/** Algo que os carros do trânsito devem evitar (jogador, carro parado, pedestre). */
export interface Obstacle {
  x: number;
  z: number;
  /** Meia-largura (m) */
  raio: number;
  /** Meio-comprimento na direção da rua (m); igual ao raio se omitido */
  meioComprimento?: number;
  /** O jogador conta para buzinar */
  jogador?: boolean;
}

const ROAD_LIFT = 0.1;
const CORES = [0xb8bcc2, 0x7a1e22, 0x1d3f8f, 0xe8e8e8, 0x2b2b2b, 0x3f6b4a, 0x8a6d3b, 0x5a5f66, 0xc9c2b0, 0x24425e];
/** Velocidade de cada tipo de rua (m/s): 50 km/h nas principais, 30 nas de bairro. */
const LIMITE: Record<string, number> = { primary: 13.5, primary_link: 10, secondary: 12.5, tertiary: 11, tertiary_link: 9, trunk: 15 };
const LIMITE_PADRAO = 8.3;

type Estado = 'dirigindo' | 'batido';

export class TrafficCar {
  estado: Estado = 'dirigindo';
  speed = 0;
  /** Deslocamento lateral atual e desejado (para desviar de carro parado). */
  private desvio = 0;
  private desvioAlvo = 0;
  private offsetAtual: number;
  private parado = 0;
  private livre = 0;
  private buzinaEspera = 0;
  private batidoTempo = 0;
  motoristaDentro = true;
  readonly x = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, 1);
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly prevRot = new THREE.Quaternion();
  private readonly currRot = new THREE.Quaternion();
  private readonly sample: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private readonly tmp: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private yawRate = 0;
  private lastYaw = 0;
  readonly personalidade: number;

  constructor(
    readonly spec: VehicleSpec,
    readonly color: number,
    readonly model: CarModel,
    readonly body: RigidBody,
    readonly collider: Collider,
    readonly route: Route,
    rnd: () => number,
  ) {
    this.personalidade = 0.85 + rnd() * 0.3;
    this.offsetAtual = this.laneOffset();
    this.place(1 / 60, true);
  }

  get meioComprimento(): number {
    return this.spec.caixa[2];
  }

  get yaw(): number {
    return Math.atan2(this.dir.x, this.dir.z);
  }

  private laneOffset(): number {
    const r = this.route.g.edges[this.route.edge].rua;
    return r.maoUnica ? 0 : r.largura / 4;
  }

  /** Limite de velocidade da rua, reduzido antes das curvas. */
  private targetSpeed(): number {
    const g = this.route.g;
    const rua = g.edges[this.route.edge].rua;
    let v = (LIMITE[rua.tipo] ?? LIMITE_PADRAO) * this.personalidade;
    const next = this.route.next;
    if (next >= 0) {
      const ang = g.turnAngle(this.route.edge, next);
      if (ang > 0.35) {
        const vCurva = 3.5 + (1 - Math.min(ang, Math.PI / 2) / (Math.PI / 2)) * 5;
        const d = this.route.toEnd;
        // freia aos poucos até a esquina
        v = Math.min(v, vCurva + Math.max(0, d - 4) * 0.6);
      }
    }
    return v;
  }

  /**
   * Um passo da IA. Devolve false quando o carro deve sumir.
   */
  update(dt: number, others: readonly TrafficCar[], obstacles: readonly Obstacle[]): boolean {
    if (this.estado === 'batido') {
      this.batidoTempo += dt;
      this.capture();
      return true;
    }
    let alvo = this.targetSpeed();

    // O que está na frente, na faixa por onde o carro vai passar
    const look = 7 + this.speed * 2.2;
    const rx = -this.dir.z, rz = this.dir.x; // direita
    let gapMin = Infinity;
    let bloqueioEstatico = false;
    let bloqueioJogador = false;
    const check = (ox: number, oz: number, raio: number, meio: number, estatico: boolean, jogador: boolean) => {
      const dx = ox - this.x.x, dz = oz - this.x.z;
      const fwd = dx * this.dir.x + dz * this.dir.z;
      if (fwd <= 0 || fwd > look + meio) return;
      const lat = dx * rx + dz * rz;
      if (Math.abs(lat) > 0.95 + raio) return;
      const gap = fwd - this.meioComprimento - meio;
      if (gap < gapMin) {
        gapMin = gap;
        bloqueioEstatico = estatico;
        bloqueioJogador = jogador;
      }
    };
    for (const o of others) {
      if (o === this) continue;
      // carro vindo na contramão do mesmo trecho não bloqueia (cada um na sua faixa)
      const cos = o.dir.x * this.dir.x + o.dir.z * this.dir.z;
      if (o.estado === 'dirigindo' && cos < -0.5) continue;
      const parado = o.estado === 'batido' || (o.speed < 0.3 && o.parado > 3);
      check(o.x.x, o.x.z, o.spec.caixa[0], o.meioComprimento * (Math.abs(cos) > 0.5 ? 1 : 0.5), parado, false);
    }
    for (const o of obstacles) check(o.x, o.z, o.raio, o.meioComprimento ?? o.raio, !o.jogador, !!o.jogador);
    if (gapMin < Infinity) alvo = Math.min(alvo, Math.max(0, (gapMin - 2.0) * 0.8));

    // acelera devagar, freia forte
    const acc = alvo > this.speed ? 2.2 : 7;
    this.speed += THREE.MathUtils.clamp(alvo - this.speed, -acc * dt, acc * dt);
    if (alvo < 0.05 && this.speed < 0.05) this.speed = 0;

    // Parado atrás de algo que não anda: desvia pela esquerda
    if (this.speed < 0.3 && alvo < 0.3) this.parado += dt;
    else this.parado = Math.max(0, this.parado - dt * 2);
    if (gapMin === Infinity) this.livre += dt;
    else this.livre = 0;
    if (this.parado > 2.5 && bloqueioEstatico) this.desvioAlvo = -2.4;
    if (this.livre > 2.5) this.desvioAlvo = 0;
    this.desvio += THREE.MathUtils.clamp(this.desvioAlvo - this.desvio, -1.2 * dt, 1.2 * dt);

    // Buzina para o jogador que está no caminho
    this.buzinaEspera -= dt;
    if (bloqueioJogador && this.parado > 1.2 && this.buzinaEspera <= 0) {
      this.buzinaEspera = 4 + Math.random() * 3;
      events.emit('buzina', { x: this.x.x, y: this.x.y, z: this.x.z });
    }

    if (!this.route.advance(this.speed * dt)) return false;
    this.place(dt, false);
    // preso há muito tempo (engarrafamento sem saída): some
    return this.parado < 25;
  }

  /** Coloca o corpo cinemático no ponto da faixa. */
  private place(dt: number, snap: boolean): void {
    const off = this.laneOffset() + this.desvio;
    this.offsetAtual = snap ? off : this.offsetAtual + THREE.MathUtils.clamp(off - this.offsetAtual, -1.5 * dt, 1.5 * dt);
    const p = this.route.lanePoint(this.offsetAtual, this.sample, 3.5);
    const L = this.meioComprimento;
    const yF = this.route.at(L, this.tmp).y;
    const yB = this.route.at(-L, this.tmp).y;
    const y = (yF + yB) / 2 + ROAD_LIFT;
    this.x.set(p.x, y, p.z);
    this.dir.set(p.dx, 0, p.dz);
    const yaw = Math.atan2(p.dx, p.dz);
    let dy = yaw - this.lastYaw;
    if (dy > Math.PI) dy -= 2 * Math.PI;
    if (dy < -Math.PI) dy += 2 * Math.PI;
    this.yawRate = snap ? 0 : dy / dt;
    this.lastYaw = yaw;
    const pitch = -Math.atan2(yF - yB, 2 * L);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    if (snap) {
      this.body.setTranslation(this.x, true);
      this.body.setRotation(q, true);
    } else {
      this.body.setNextKinematicTranslation(this.x);
      this.body.setNextKinematicRotation(q);
    }
    this.prevPos.copy(snap ? this.x : this.currPos);
    this.prevRot.copy(snap ? q : this.currRot);
    this.currPos.copy(this.x);
    this.currRot.copy(q);
  }

  private capture(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.prevPos.copy(this.currPos);
    this.prevRot.copy(this.currRot);
    this.currPos.set(t.x, t.y, t.z);
    this.currRot.set(r.x, r.y, r.z, r.w);
    this.x.copy(this.currPos);
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(this.currRot);
    this.dir.set(f.x, 0, f.z).normalize();
    const v = this.body.linvel();
    this.speed = Math.hypot(v.x, v.z);
  }

  /** Vira um objeto físico comum (depois de uma batida). */
  crash(physics: Physics): void {
    if (this.estado === 'batido') return;
    const R = physics.rapier;
    const v = this.dir.clone().multiplyScalar(this.speed);
    this.estado = 'batido';
    this.body.setBodyType(R.RigidBodyType.Dynamic, true);
    this.collider.setMass(this.spec.massa);
    this.body.setLinvel({ x: v.x, y: 0, z: v.z }, true);
    this.body.setLinearDamping(0.6);
    this.body.setAngularDamping(1.5);
  }

  get tempoBatido(): number {
    return this.batidoTempo;
  }

  syncVisual(alpha: number, dt: number): void {
    const o = this.model.object;
    o.position.lerpVectors(this.prevPos, this.currPos, alpha);
    o.quaternion.slerpQuaternions(this.prevRot, this.currRot, alpha);
    const giro = (this.speed * dt) / this.spec.raioRoda;
    for (const r of this.model.rodas) r.rotation.x += giro;
    const steer = this.speed > 0.5 ? THREE.MathUtils.clamp(Math.atan((this.yawRate * 2.5) / this.speed), -0.5, 0.5) : 0;
    for (const e of this.model.esterco) e.rotation.y += (steer - e.rotation.y) * Math.min(1, dt * 8);
  }

  /** Ponto ao lado da porta do motorista (lado esquerdo = +X). */
  doorPosition(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(this.spec.caixa[0] + 0.7, 0, 0.3).applyQuaternion(this.model.object.quaternion).add(this.model.object.position);
  }
}

export interface TrafficOptions {
  /** Quantos carros no máximo em volta do jogador */
  maximo: number;
  /** Raio onde existem carros (m) */
  raio: number;
}

/**
 * O trânsito: carros que nascem longe do jogador, rodam pelas ruas
 * respeitando mão única, freiam para quem está na frente e somem longe.
 */
export class TrafficSystem {
  readonly cars: TrafficCar[] = [];
  private pendentes = 0;
  private seed = 987654321;
  private iniciado = false;
  private readonly tmp: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  /** Chamado quando o motorista sai de um carro (batida ou roubo). */
  onMotoristaSaiu: (x: number, z: number, deQuem: THREE.Vector3) => void = () => {};

  constructor(
    private readonly physics: Physics,
    private readonly scene: THREE.Scene,
    readonly graph: RoadGraph,
    private readonly opt: TrafficOptions = { maximo: 22, raio: 230 },
  ) {}

  private rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);

  static async preload(): Promise<void> {
    await Promise.all(FROTA.map(([s]) => loadCarModel(s, 0xffffff)));
  }

  private async spawn(focus: THREE.Vector3, minDist: number): Promise<void> {
    const g = this.graph;
    const cands = g.edgesNear(focus.x, focus.z, this.opt.raio);
    if (!cands.length) return;
    for (let tentativa = 0; tentativa < 12; tentativa++) {
      const edge = cands[Math.floor(this.rnd() * cands.length)];
      const e = g.edges[edge];
      if (e.comprimento < 12) continue;
      const s = 4 + this.rnd() * (e.comprimento - 8);
      g.sample(edge, s, this.tmp);
      const d = Math.hypot(this.tmp.x - focus.x, this.tmp.z - focus.z);
      if (d < minDist || d > this.opt.raio) continue;
      if (this.cars.some((c) => Math.hypot(c.x.x - this.tmp.x, c.x.z - this.tmp.z) < 14)) continue;
      const r = this.rnd();
      const spec = sortearModelo(r);
      const color = CORES[Math.floor(this.rnd() * CORES.length)];
      this.pendentes++;
      try {
        const model = await loadCarModel(spec, color);
        const R = this.physics.rapier;
        const body = this.physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.tmp.x, this.tmp.y + 0.1, this.tmp.z));
        const [hx, hy, hz] = spec.caixa;
        const collider = this.physics.world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, spec.alturaCaixa, 0).setFriction(0.5), body);
        const route = new Route(g, edge, s, this.rnd);
        const car = new TrafficCar(spec, color, model, body, collider, route, this.rnd);
        this.scene.add(model.object);
        this.cars.push(car);
      } finally {
        this.pendentes--;
      }
      return;
    }
  }

  remove(car: TrafficCar): void {
    const i = this.cars.indexOf(car);
    if (i < 0) return;
    this.cars.splice(i, 1);
    this.scene.remove(car.model.object);
    this.physics.world.removeRigidBody(car.body);
  }

  /**
   * Um passo fixo. `focus` é onde o jogador está; `playerCar` é o collider
   * do carro do jogador, para detectar batidas.
   */
  fixedUpdate(dt: number, focus: THREE.Vector3, obstacles: readonly Obstacle[], playerCar: Collider | null, playerCarPos: THREE.Vector3 | null): void {
    // nascer e sumir
    const faltam = this.opt.maximo - this.cars.length - this.pendentes;
    if (faltam > 0 && this.pendentes < 2) void this.spawn(focus, this.iniciado ? 140 : 25);
    if (!this.iniciado && this.cars.length >= this.opt.maximo * 0.8) this.iniciado = true;
    if (!this.iniciado && this.pendentes === 0 && this.cars.length < this.opt.maximo) for (let k = 0; k < 3; k++) void this.spawn(focus, 25);

    for (const car of [...this.cars]) {
      const d = car.x.distanceTo(focus);
      const vivo = car.update(dt, this.cars, obstacles);
      const longe = d > this.opt.raio + 40;
      const abandonado = car.estado === 'batido' && car.tempoBatido > 40 && d > 60;
      if (!vivo || longe || abandonado) {
        if (!vivo && d < 60) {
          // carro preso perto do jogador: só some se estiver fora de vista (longe)
          if (car.estado === 'dirigindo') car.speed = 0;
          continue;
        }
        this.remove(car);
        continue;
      }
      // batida com o carro do jogador
      if (playerCar && playerCarPos && car.estado === 'dirigindo' && car.x.distanceTo(playerCarPos) < 7) {
        let hit = false;
        this.physics.world.contactPair(car.collider, playerCar, (m) => {
          if (m.numContacts() > 0) hit = true;
        });
        if (hit) {
          car.crash(this.physics);
          events.emit('batida', { x: car.x.x, y: car.x.y, z: car.x.z });
          // o motorista sai assustado depois de um tempo
          setTimeout(() => this.driverLeaves(car, playerCarPos.clone()), 1800);
        }
      }
    }
  }

  private driverLeaves(car: TrafficCar, from: THREE.Vector3): void {
    if (!car.motoristaDentro || !this.cars.includes(car)) return;
    car.motoristaDentro = false;
    const p = car.doorPosition();
    this.onMotoristaSaiu(p.x, p.z, from);
  }

  /** Carro do trânsito mais perto de uma posição (para roubar). */
  nearestDoor(pos: THREE.Vector3, maxDist: number): TrafficCar | null {
    let best: TrafficCar | null = null;
    let bestD = maxDist;
    const door = new THREE.Vector3();
    for (const c of this.cars) {
      const d = c.doorPosition(door).distanceTo(pos);
      if (d < bestD) (best = c), (bestD = d);
    }
    return best;
  }

  syncVisual(alpha: number, dt: number): void {
    for (const c of this.cars) c.syncVisual(alpha, dt);
  }
}
