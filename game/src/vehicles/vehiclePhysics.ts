import type { Collider, DynamicRayCastVehicleController, RigidBody } from '@dimforge/rapier3d-compat';
import type { Physics } from '../physics/physics';
import type { VehicleSpec } from './specs';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Comandos do motorista, de -1 a 1 (ou 0/1). Vêm do jogador ou da IA. */
export interface DriveInput {
  acelerador: number; // 0..1
  freio: number; // 0..1 (parado ou andando de ré: vira ré)
  direcao: number; // -1 esquerda .. 1 direita
  freioDeMao: boolean;
}

export const NEUTRO: DriveInput = { acelerador: 0, freio: 0, direcao: 0, freioDeMao: false };

const STEER_SPEED = 3.2; // rad/s com que o volante gira
const REVERSE_FACTOR = 0.5;

/**
 * Física do carro com o controlador de veículo por raycast do Rapier.
 * Não depende de Three.js, então pode ser usada no servidor de testes e pela IA.
 * Rodas: 0 = dianteira esq., 1 = dianteira dir., 2 = traseira esq., 3 = traseira dir.
 */
export class VehiclePhysics {
  readonly body: RigidBody;
  readonly collider: Collider;
  readonly controller: DynamicRayCastVehicleController;
  private steer = 0;

  constructor(
    private readonly physics: Physics,
    readonly spec: VehicleSpec,
    /** Centro de cada roda em repouso, no sistema do carro (+Z frente). */
    wheelCenters: Vec3[],
    position: Vec3,
    yaw = 0,
  ) {
    const { rapier: R, world } = physics;
    const half = yaw / 2;
    this.body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) })
        .setCanSleep(false) // o controlador de veículo não acorda o corpo sozinho
        .setCcdEnabled(true)
        .setLinearDamping(0.05)
        .setAngularDamping(0.4),
    );

    const [hx, hy, hz] = spec.caixa;
    const m = spec.massa;
    // Inércia de uma caixa; centro de massa baixo para não capotar fácil.
    const ix = (m / 12) * ((2 * hy) ** 2 + (2 * hz) ** 2);
    const iy = (m / 12) * ((2 * hx) ** 2 + (2 * hz) ** 2);
    const iz = (m / 12) * ((2 * hx) ** 2 + (2 * hy) ** 2);
    this.collider = world.createCollider(
      R.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(0, spec.alturaCaixa, 0)
        .setMassProperties(m, { x: 0, y: spec.centroDeMassaY - spec.alturaCaixa, z: 0 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.4)
        .setRestitution(0.1),
      this.body,
    );

    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    for (const c of wheelCenters) {
      // O ponto de fixação fica acima do centro da roda pelo comprimento de repouso.
      this.controller.addWheel(
        { x: c.x, y: c.y + spec.suspensaoRepouso, z: c.z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        spec.suspensaoRepouso,
        spec.raioRoda,
      );
    }
    for (let i = 0; i < wheelCenters.length; i++) {
      this.controller.setWheelSuspensionStiffness(i, spec.rigidezSuspensao);
      this.controller.setWheelSuspensionCompression(i, spec.amortecimentoCompressao);
      this.controller.setWheelSuspensionRelaxation(i, spec.amortecimentoRetorno);
      this.controller.setWheelMaxSuspensionTravel(i, spec.suspensaoCurso);
      this.controller.setWheelMaxSuspensionForce(i, spec.massa * 60);
      this.controller.setWheelFrictionSlip(i, spec.aderencia);
      this.controller.setWheelSideFrictionStiffness(i, spec.aderenciaLateral);
    }
  }

  /** Velocidade para a frente em m/s (negativa = ré). */
  get forwardSpeed(): number {
    return this.controller.currentVehicleSpeed();
  }

  get steering(): number {
    return this.steer;
  }

  private isDriven(i: number): boolean {
    const t = this.spec.tracao;
    return t === 'integral' || (t === 'dianteira' ? i < 2 : i >= 2);
  }

  fixedUpdate(dt: number, input: DriveInput): void {
    const s = this.spec;
    const speed = this.forwardSpeed;
    const absSpeed = Math.abs(speed);

    // Volante: menos esterço em alta velocidade, para não rodar na reta.
    const maxSteer = s.estercoMaximo * (1 / (1 + absSpeed / 18));
    const target = -input.direcao * maxSteer; // +direção (direita) gira para -X
    const step = STEER_SPEED * dt;
    this.steer += Math.max(-step, Math.min(step, target - this.steer));
    if (!input.direcao) this.steer *= 1 - Math.min(1, 6 * dt); // volta ao centro

    // Acelerador e freio. Freio com o carro parado vira ré.
    let engine = 0;
    let brake = 0;
    if (input.acelerador > 0) {
      if (speed < -0.5) brake = s.forcaFreio * input.acelerador;
      else if (speed < s.velocidadeMaxima) engine = s.forcaMotor * input.acelerador;
    }
    if (input.freio > 0) {
      if (speed > 0.5) brake = s.forcaFreio * input.freio;
      else if (speed > -s.velocidadeMaxima * 0.3) engine = -s.forcaMotor * REVERSE_FACTOR * input.freio;
    }
    // Freio motor leve quando solta tudo
    if (!input.acelerador && !input.freio) brake = s.forcaFreio * 0.04;

    const n = this.controller.numWheels();
    for (let i = 0; i < n; i++) {
      const front = i < 2;
      this.controller.setWheelSteering(i, front ? this.steer : 0);
      this.controller.setWheelEngineForce(i, this.isDriven(i) ? engine : 0);
      const hand = !front && input.freioDeMao ? s.forcaFreioDeMao : 0;
      this.controller.setWheelBrake(i, brake + hand);
      // Freio de mão solta a traseira para derrapar
      this.controller.setWheelFrictionSlip(i, !front && input.freioDeMao ? s.aderencia * 0.45 : s.aderencia);
    }

    this.controller.updateVehicle(dt);
  }

  /** Desvira o carro (tecla R quando capotar). */
  reset(): void {
    const t = this.body.translation();
    const q = this.body.rotation();
    const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
    this.body.setTranslation({ x: t.x, y: t.y + 1.5, z: t.z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Põe o carro parado num lugar (IA desatolando longe da vista). */
  place(x: number, y: number, z: number, yaw: number): void {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  dispose(): void {
    this.physics.world.removeVehicleController(this.controller);
    this.physics.world.removeRigidBody(this.body);
  }
}
