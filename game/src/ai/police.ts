import * as THREE from 'three';
import type { Collider, KinematicCharacterController, RigidBody } from '@dimforge/rapier3d-compat';
import type { Physics } from '../physics/physics';
import { loadGLTF } from '../core/assets';
import { events } from '../core/events';
import { Vehicle } from '../vehicles/vehicle';
import { VIATURA } from '../vehicles/specs';
import { NEUTRO } from '../vehicles/vehiclePhysics';
import { ARMAS } from '../combat/weapons';
import type { Autor, Combat, Target } from '../combat/combat';
import type { Wanted } from '../crime/wanted';
import type { EdgeSample, RoadGraph } from './roadGraph';
import { AIDriver } from './aiDriver';
import { createPedestrianModel, loadPedestrianTemplate, POLICIAL_MODELO, type PedClip, type PedestrianModel } from './pedestrianModel';

/** Viaturas por número de estrelas. */
const VIATURAS_POR_NIVEL = [0, 1, 2, 3, 4, 5];
const ARMA_POLICIA = { ...ARMAS.pistola, dano: 7, dispersao: 0 };
const HALF = 0.55, RADIUS = 0.33, FOOT = HALF + RADIUS;

/** O que a polícia precisa saber do jogador. */
export interface PoliceContext {
  /** Onde o jogador está (pés, ou o carro) */
  pos: THREE.Vector3;
  /** Carro em que o jogador está, ou null a pé */
  carro: Vehicle | null;
  /** Velocidade do jogador (m/s) */
  velocidade: number;
  /** O colisor que representa o jogador (para a linha de visão) */
  colisor: Collider;
  alvo: Target;
  /** Jogador dentro de um interior (a polícia espera na porta) */
  dentro: boolean;
}

type EstadoCarro = 'perseguindo' | 'parado' | 'indo_embora';

class PoliceCar {
  estado: EstadoCarro = 'perseguindo';
  dentro = 2; // policiais dentro
  readonly driver: AIDriver;
  semJogador = 0;
  constructor(
    readonly vehicle: Vehicle,
    g: RoadGraph,
  ) {
    this.driver = new AIDriver(g);
    this.driver.velocidade = 20 + Math.random() * 6;
  }
}

class Officer implements Target {
  readonly tipo = 'policial' as const;
  altura = 1.8;
  raio = 0.34;
  vida = 120;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  estado: 'correndo' | 'mirando' | 'voltando' | 'caido' = 'correndo';
  espera = 0.6 + Math.random() * 0.6;
  prender = 0;
  private velY = 0;
  private speed = 0;
  private caidoT = 0;
  tempoCaido = 0;
  private readonly weights: Record<PedClip, number> = { Idle: 1, Walk: 0, Run: 0, Aim: 0, Rendido: 0 };
  readonly body: RigidBody;
  readonly collider: Collider;
  private readonly controller: KinematicCharacterController;

  constructor(
    private readonly physics: Physics,
    readonly model: PedestrianModel,
    readonly arma: THREE.Object3D,
    at: THREE.Vector3,
    public car: PoliceCar | null,
  ) {
    const { rapier: R, world } = physics;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y + FOOT, at.z));
    this.collider = world.createCollider(R.ColliderDesc.capsule(HALF, RADIUS), this.body);
    this.controller = world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, false);
    this.controller.enableSnapToGround(0.4);
    this.pos.copy(at);
    model.object.position.copy(at);
  }

  get vivo(): boolean {
    return this.estado !== 'caido';
  }

  ferir(dano: number, de: THREE.Vector3, autor: Autor): void {
    if (!this.vivo || autor === 'policia') return;
    this.vida -= dano;
    const morreu = this.vida <= 0;
    if (morreu) {
      this.estado = 'caido';
      this.yaw = Math.atan2(de.x - this.pos.x, de.z - this.pos.z);
      this.model.mixer.stopAllAction();
      this.collider.setEnabled(false);
    }
    events.emit('pessoa_ferida', { x: this.pos.x, y: this.pos.y, z: this.pos.z, tipo: 'policial', morreu, autor });
  }

  /** Anda na direção de (tx, tz) com a velocidade `v` (0 = parado). */
  move(dt: number, tx: number, tz: number, v: number, olhar: THREE.Vector3 | null): void {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const vx = d > 0.1 ? (dx / d) * v : 0;
    const vz = d > 0.1 ? (dz / d) * v : 0;
    this.velY -= 20 * dt;
    this.controller.computeColliderMovement(this.collider, { x: vx * dt, y: this.velY * dt, z: vz * dt });
    const m = this.controller.computedMovement();
    if (this.controller.computedGrounded()) this.velY = 0;
    const t = this.body.translation();
    const next = { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z };
    this.body.setNextKinematicTranslation(next);
    this.pos.set(next.x, next.y - FOOT, next.z);
    this.speed = Math.hypot(m.x, m.z) / dt;
    const look = olhar ? Math.atan2(olhar.x - this.pos.x, olhar.z - this.pos.z) : this.speed > 0.3 ? Math.atan2(vx, vz) : this.yaw;
    let dy = look - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 10);
  }

  syncVisual(dt: number): void {
    const o = this.model.object;
    if (this.estado === 'caido') {
      this.caidoT += dt;
      o.position.copy(this.pos);
      o.rotation.set(0, this.yaw, 0);
      const k = Math.min(1, this.caidoT / 0.35);
      o.rotateX((-Math.PI / 2) * k * k);
      this.arma.visible = false;
      return;
    }
    o.position.lerp(this.pos, Math.min(1, dt * 15));
    o.rotation.set(0, this.yaw, 0);
    const target: Record<PedClip, number> = { Idle: 0, Walk: 0, Run: 0, Aim: 0, Rendido: 0 };
    if (this.estado === 'mirando' && this.speed < 1) target.Aim = 1;
    else if (this.speed > 2.5) target.Run = 1;
    else if (this.speed > 0.2) target.Walk = 1;
    else target.Idle = 1;
    const k = 1 - Math.exp(-10 * dt);
    const a = this.model.actions;
    for (const c of Object.keys(target) as PedClip[]) {
      this.weights[c] += (target[c] - this.weights[c]) * k;
      a[c].setEffectiveWeight(this.weights[c]);
    }
    a.Run.timeScale = THREE.MathUtils.clamp(this.speed / 4.6, 0.6, 1.4);
    this.model.mixer.update(dt);
  }

  muzzle(target = new THREE.Vector3()): THREE.Vector3 {
    return this.arma.localToWorld(target.set(0, 0.08, 0.17));
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.model.object);
    this.physics.world.removeCharacterController(this.controller);
    this.physics.world.removeRigidBody(this.body);
    this.model.material.dispose();
  }
}

/**
 * A polícia: viaturas que nascem conforme as estrelas, seguem o jogador pelas
 * ruas (ou o último lugar onde foi visto), param perto dele e soltam
 * policiais que prendem (1 estrela) ou atiram (2 ou mais).
 */
export class PoliceSystem {
  readonly cars: PoliceCar[] = [];
  readonly officers: Officer[] = [];
  private pendentes = 0;
  private ver = 0;
  visto = false;
  private sirene = 0;
  private sirMats: THREE.MeshStandardMaterial[] = [];
  private readonly tmp: EdgeSample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private seed = 13579;
  /** Chamado quando o jogador é preso. */
  onPreso: () => void = () => {};

  constructor(
    private readonly physics: Physics,
    private readonly scene: THREE.Scene,
    private readonly graph: RoadGraph,
    private readonly combat: Combat,
    private readonly wanted: Wanted,
  ) {}

  private rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);

  static async preload(): Promise<void> {
    await Promise.all([loadGLTF(VIATURA.modelo), loadGLTF('models/armas/pistola.glb'), loadPedestrianTemplate(POLICIAL_MODELO)]);
  }

  get vehicles(): Vehicle[] {
    return this.cars.map((c) => c.vehicle);
  }

  targets(): Target[] {
    return this.officers;
  }

  private async spawnCar(ctx: PoliceContext): Promise<void> {
    const g = this.graph;
    const centro = this.visto ? ctx.pos : new THREE.Vector3(this.wanted.ultimaVista.x, 0, this.wanted.ultimaVista.z);
    const cands = g.edgesNear(centro.x, centro.z, 230);
    for (let t = 0; t < 15 && cands.length; t++) {
      const e = cands[Math.floor(this.rnd() * cands.length)];
      const edge = g.edges[e];
      if (edge.comprimento < 10) continue;
      g.sample(e, this.rnd() * edge.comprimento, this.tmp);
      const d = Math.hypot(this.tmp.x - ctx.pos.x, this.tmp.z - ctx.pos.z);
      if (d < 90 || d > 220) continue;
      this.pendentes++;
      try {
        const v = await Vehicle.create(this.physics, VIATURA, { x: this.tmp.x, y: this.tmp.y + 0.45, z: this.tmp.z }, Math.atan2(this.tmp.dx, this.tmp.dz));
        this.scene.add(v.object);
        if (!this.sirMats.length)
          v.object.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (m && (m.name === 'Sirene_Azul' || m.name === 'Sirene_Vermelha') && !this.sirMats.includes(m)) this.sirMats.push(m);
          });
        this.cars.push(new PoliceCar(v, g));
      } finally {
        this.pendentes--;
      }
      return;
    }
  }

  private async spawnOfficer(car: PoliceCar, lado: 1 | -1): Promise<void> {
    const v = car.vehicle;
    const p = new THREE.Vector3(lado * (v.spec.caixa[0] + 0.7), 0.1, 0.3).applyQuaternion(v.object.quaternion).add(v.position);
    const model = createPedestrianModel(this.rnd, POLICIAL_MODELO);
    const pistola = (await loadGLTF('models/armas/pistola.glb')).scene.clone(true);
    // arma na mão direita: a frente da arma (+Z) segue o osso (+Y)
    const mao = model.object.getObjectByName('handR') ?? model.object.getObjectByName('hand.R');
    const suporte = new THREE.Group();
    suporte.add(pistola);
    pistola.rotation.x = -Math.PI / 2;
    pistola.position.set(0, 0.06, 0.02);
    (mao ?? model.object).add(suporte);
    pistola.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : null));
    const off = new Officer(this.physics, model, suporte, p, car);
    off.yaw = v.yaw;
    this.scene.add(model.object);
    this.officers.push(off);
  }

  /** O jogador entrou numa viatura: ela deixa de ser da polícia. */
  release(v: Vehicle): boolean {
    const i = this.cars.findIndex((c) => c.vehicle === v);
    if (i < 0) return false;
    this.cars.splice(i, 1);
    for (const o of this.officers) if (o.car?.vehicle === v) o.car = null;
    return true;
  }

  private removeCar(c: PoliceCar): void {
    const i = this.cars.indexOf(c);
    if (i >= 0) this.cars.splice(i, 1);
    this.scene.remove(c.vehicle.object);
    c.vehicle.physics.dispose();
    for (const o of this.officers) if (o.car === c) o.car = null;
  }

  private removeOfficer(o: Officer): void {
    const i = this.officers.indexOf(o);
    if (i >= 0) this.officers.splice(i, 1);
    o.dispose(this.scene);
  }

  /** Passo fixo, antes do passo de física. */
  fixedUpdate(dt: number, ctx: PoliceContext): void {
    const estrelas = this.wanted.estrelas;
    const alvoPos = this.visto ? ctx.pos : new THREE.Vector3(this.wanted.ultimaVista.x, ctx.pos.y, this.wanted.ultimaVista.z);

    // viaturas que faltam
    const vivos = this.cars.filter((c) => c.estado !== 'indo_embora').length;
    if (estrelas > 0 && vivos + this.pendentes < VIATURAS_POR_NIVEL[estrelas] && this.pendentes === 0) void this.spawnCar(ctx);

    // quem vê o jogador
    this.ver -= dt;
    if (this.ver <= 0) {
      this.ver = 0.3;
      this.visto = false;
      if (estrelas > 0 && !ctx.dentro) {
        const peito = ctx.pos.clone().setY(ctx.pos.y + 1.3);
        const olhos: { p: THREE.Vector3; ignore: Collider }[] = [];
        for (const o of this.officers) if (o.vivo) olhos.push({ p: o.pos.clone().setY(o.pos.y + 1.6), ignore: o.collider });
        for (const c of this.cars) if (c.dentro > 0) olhos.push({ p: c.vehicle.position.clone().setY(c.vehicle.position.y + 1.3), ignore: c.vehicle.physics.collider });
        for (const e of olhos) {
          if (e.p.distanceTo(peito) > 60) continue;
          if (this.combat.canSee(e.p, peito, e.ignore, ctx.colisor)) {
            this.visto = true;
            break;
          }
        }
      }
    }

    // viaturas
    for (const c of [...this.cars]) {
      const v = c.vehicle;
      const d = v.position.distanceTo(ctx.pos);
      if (estrelas === 0 && c.estado !== 'indo_embora') c.estado = 'indo_embora';
      if (c.estado === 'indo_embora') {
        // todos de volta? então vai embora e some longe
        if (this.officers.some((o) => o.car === c && o.vivo)) {
          v.fixedUpdate(dt, { ...NEUTRO, freioDeMao: true });
          continue;
        }
        if (c.dentro === 0 || d > 150) {
          this.removeCar(c);
          continue;
        }
        const fuga = v.position.clone().add(v.position.clone().sub(ctx.pos).setY(0).normalize().multiplyScalar(200));
        v.fixedUpdate(dt, c.driver.drive(v, fuga, dt, 0));
        continue;
      }
      if (d > 320) {
        this.removeCar(c);
        continue;
      }
      if (c.estado === 'perseguindo') {
        const jogadorDevagar = !ctx.carro || ctx.velocidade < 3;
        const parar = ctx.dentro || jogadorDevagar ? 9 : 0;
        v.fixedUpdate(dt, c.driver.drive(v, alvoPos, dt, parar));
        // atolada (bateu, capotou) e longe da vista: volta para a rua mais à frente
        const capotado = new THREE.Vector3(0, 1, 0).applyQuaternion(v.object.quaternion).y < 0.3;
        if ((c.driver.travado > 4 || (capotado && c.driver.travado > 1.5)) && d > 45) {
          const pt = c.driver.pontoAdiante(d > 120 ? 40 : 15);
          if (pt) v.physics.place(pt.x, pt.y + 0.6, pt.z, pt.yaw);
        }
        if (this.visto && jogadorDevagar && d < 22 && Math.abs(v.physics.forwardSpeed) < 1.2 && c.dentro > 0) {
          c.estado = 'parado';
          const n = c.dentro;
          c.dentro = 0;
          void this.spawnOfficer(c, 1);
          if (n > 1) void this.spawnOfficer(c, -1);
        }
      } else if (c.estado === 'parado') {
        v.fixedUpdate(dt, { ...NEUTRO, freioDeMao: true });
        // todos os policiais desta viatura voltaram: segue perseguindo
        if (!this.officers.some((o) => o.car === c && o.vivo) && c.dentro > 0) c.estado = 'perseguindo';
      }
    }

    // policiais a pé
    const peito = ctx.pos.clone().setY(ctx.pos.y + 1.25);
    for (const o of [...this.officers]) {
      if (!o.vivo) {
        o.tempoCaido += dt;
        if (o.tempoCaido > 25 || o.pos.distanceTo(ctx.pos) > 120) this.removeOfficer(o);
        continue;
      }
      const d = Math.hypot(o.pos.x - ctx.pos.x, o.pos.z - ctx.pos.z);
      const voltar = estrelas === 0 || (ctx.carro && ctx.velocidade > 4 && d > 30) || ctx.dentro;
      if (voltar && o.car) {
        o.estado = 'voltando';
        const cp = o.car.vehicle.position;
        o.move(dt, cp.x, cp.z, 5, null);
        if (o.pos.distanceTo(cp) < 3) {
          o.car.dentro++;
          this.removeOfficer(o);
        }
        continue;
      }
      if (voltar && !o.car) {
        if (d > 50) this.removeOfficer(o);
        else o.move(dt, o.pos.x, o.pos.z, 0, null);
        continue;
      }
      // perseguição a pé
      const atirar = estrelas >= 2;
      const ve = this.visto && d < 40;
      const pertoIdeal = atirar ? 9 : 1.1;
      if (d > pertoIdeal + 1 || !ve) {
        o.estado = 'correndo';
        o.move(dt, ctx.pos.x, ctx.pos.z, d > 15 ? 5.2 : 3.2, null);
      } else {
        o.estado = atirar ? 'mirando' : 'correndo';
        o.move(dt, o.pos.x, o.pos.z, 0, ctx.pos);
      }
      // atira
      o.espera -= dt;
      if (atirar && ve && o.espera <= 0) {
        o.espera = 0.7 + Math.random() * 0.6;
        const olho = o.pos.clone().setY(o.pos.y + 1.45);
        if (this.combat.canSee(olho, peito, o.collider, ctx.colisor)) {
          o.estado = 'mirando';
          const dir = peito.clone().sub(olho).normalize();
          const erro = 0.04 + d * 0.0015 + ctx.velocidade * 0.008;
          dir.x += (Math.random() - 0.5) * 2 * erro;
          dir.y += (Math.random() - 0.5) * 2 * erro;
          dir.z += (Math.random() - 0.5) * 2 * erro;
          dir.normalize();
          this.combat.fire(olho, dir, ARMA_POLICIA, 'policia', o.collider, o, o.muzzle());
        }
      }
      // prisão: 1 estrela, policial colado e jogador a pé parado
      if (estrelas >= 1 && estrelas <= 2 && !ctx.carro && d < 1.6 && ctx.velocidade < 1.2) {
        o.prender += dt;
        if (o.prender > 1.5) {
          o.prender = 0;
          this.onPreso();
        }
      } else o.prender = Math.max(0, o.prender - dt);
    }
  }

  afterPhysics(): void {
    for (const c of this.cars) c.vehicle.afterPhysics();
  }

  syncVisual(alpha: number, dt: number): void {
    for (const c of this.cars) c.vehicle.syncVisual(alpha);
    for (const o of this.officers) o.syncVisual(dt);
    // giroflex piscando (azul e vermelho alternados)
    this.sirene += dt;
    const fase = Math.floor(this.sirene * 6) % 2;
    for (const m of this.sirMats) m.emissiveIntensity = (m.name === 'Sirene_Azul') === (fase === 0) ? 6 : 0.3;
  }

  /** Tira todo mundo (jogador preso ou morto). */
  clear(): void {
    for (const c of [...this.cars]) this.removeCar(c);
    for (const o of [...this.officers]) this.removeOfficer(o);
  }
}
