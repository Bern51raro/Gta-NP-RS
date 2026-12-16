import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import type { Input } from '../core/input';
import { events } from '../core/events';
import type { CharacterModel } from './characterModel';

export const WALK_SPEED = 2.0; // m/s
export const RUN_SPEED = 6.2; // m/s
const JUMP_SPEED = 5.2; // m/s
const GRAVITY = 20; // m/s², um pouco acima do real para o pulo não parecer "lunar"
const TURN_RATE = 12; // quão rápido o corpo gira para a direção do movimento
const ACCEL = 14; // aceleração no chão
const AIR_CONTROL = 0.25;

const HALF_HEIGHT = 0.55;
const RADIUS = 0.35;
/** Distância do centro da cápsula até os pés. */
const FOOT_OFFSET = HALF_HEIGHT + RADIUS;

/**
 * Jogador a pé, movido pelo controlador de personagem cinemático do Rapier
 * (sobe degraus, anda em ladeira, gruda no chão ao descer).
 * O visual é um CharacterModel animado (esqueleto padrão do Mixamo).
 */
export class Player {
  readonly object = new THREE.Group();
  readonly collider;
  private readonly body;
  private readonly controller;

  private velocity = new THREE.Vector3();
  grounded = false;
  /** Falso enquanto o jogador está dentro de um carro. */
  active = true;
  private facing = Math.PI; // começa de costas para a câmera
  /** Mirando: o corpo vira para a mira e não corre. */
  aimYaw: number | null = null;
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly spawn: THREE.Vector3;

  constructor(
    physics: Physics,
    scene: THREE.Scene,
    spawn: THREE.Vector3,
    private readonly model: CharacterModel,
  ) {
    this.spawn = spawn.clone();
    const { rapier: R, world } = physics;
    this.body = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + FOOT_OFFSET, spawn.z),
    );
    this.collider = world.createCollider(R.ColliderDesc.capsule(HALF_HEIGHT, RADIUS), this.body);

    this.controller = world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, false);
    this.controller.enableSnapToGround(0.4);
    this.controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(40));
    this.controller.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(45));
    this.controller.setApplyImpulsesToDynamicBodies(true);

    this.object.add(model.object);
    scene.add(this.object);

    const t = this.body.translation();
    this.currPos.set(t.x, t.y - FOOT_OFFSET, t.z);
    this.prevPos.copy(this.currPos);
    this.object.position.copy(this.currPos);
  }

  /** Posição dos pés, interpolada para o desenho. */
  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Passo fixo. `cameraYaw` define o que é "frente" para o teclado. */
  fixedUpdate(dt: number, input: Input, cameraYaw: number): void {
    // Direção desejada no plano, relativa à câmera
    const fwd = (input.isDown('frente') ? 1 : 0) - (input.isDown('tras') ? 1 : 0);
    const side = (input.isDown('direita') ? 1 : 0) - (input.isDown('esquerda') ? 1 : 0);
    const wish = new THREE.Vector3();
    if (fwd || side) {
      const sin = Math.sin(cameraYaw);
      const cos = Math.cos(cameraYaw);
      // Câmera olha para -Z quando yaw = 0
      wish.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side).normalize();
    }
    const targetSpeed = input.isDown('correr') && this.aimYaw === null ? RUN_SPEED : WALK_SPEED;
    const target = wish.multiplyScalar(targetSpeed);

    const accel = ACCEL * (this.grounded ? 1 : AIR_CONTROL);
    const k = 1 - Math.exp(-accel * dt);
    this.velocity.x += (target.x - this.velocity.x) * k;
    this.velocity.z += (target.z - this.velocity.z) * k;

    if (this.grounded) {
      if (input.wasPressed('pular')) {
        this.velocity.y = JUMP_SPEED;
        const p = this.currPos;
        events.emit('jogador_pulou', { x: p.x, y: p.y, z: p.z });
      }
    }
    this.velocity.y -= GRAVITY * dt;

    const desired = { x: this.velocity.x * dt, y: this.velocity.y * dt, z: this.velocity.z * dt };
    this.controller.computeColliderMovement(this.collider, desired);
    const moved = this.controller.computedMovement();
    const wasGrounded = this.grounded;
    // Subindo num pulo nunca conta como "no chão"
    this.grounded = this.velocity.y <= 0 && this.controller.computedGrounded();
    if (this.grounded && !wasGrounded) {
      events.emit('jogador_aterrissou', { velocidadeQueda: -this.velocity.y });
    }
    if (this.grounded) this.velocity.y = 0;
    else if (this.velocity.y > 0 && moved.y < desired.y * 0.5) this.velocity.y = 0; // bateu a cabeça

    const t = this.body.translation();
    const next = { x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z };
    this.body.setNextKinematicTranslation(next);

    this.prevPos.copy(this.currPos);
    this.currPos.set(next.x, next.y - FOOT_OFFSET, next.z);

    // Vira o corpo para onde está andando
    if (this.aimYaw !== null || this.speed > 0.3) {
      const desiredFacing = this.aimYaw ?? Math.atan2(this.velocity.x, this.velocity.z);
      let delta = desiredFacing - this.facing;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.facing += delta * (1 - Math.exp(-TURN_RATE * dt));
    }

    // Caiu do mundo: volta para o ponto inicial
    if (next.y < -1000) {
      this.body.setTranslation({ x: this.spawn.x, y: this.spawn.y + FOOT_OFFSET, z: this.spawn.z }, true);
      this.currPos.copy(this.spawn);
      this.prevPos.copy(this.spawn);
      this.velocity.set(0, 0, 0);
    }
  }

  /** Interpola entre os dois últimos passos de física para um movimento liso. */
  syncVisual(alpha: number, frameTime: number): void {
    this.object.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.object.rotation.y = this.facing;
    this.model.update(frameTime, this.speed, this.grounded, WALK_SPEED, RUN_SPEED);
  }

  get facingYaw(): number {
    return this.facing;
  }

  handPosition(target = new THREE.Vector3()): THREE.Vector3 {
    return this.model.handPosition(target);
  }

  setAim(dir: THREE.Vector3 | null): void {
    this.model.aimDir = dir;
  }

  /** Entra no carro: some do mundo e para de colidir. */
  hide(): void {
    this.active = false;
    this.object.visible = false;
    this.collider.setEnabled(false);
    this.velocity.set(0, 0, 0);
  }

  /** Sai do carro no ponto indicado, virado para `facing`. */
  showAt(feet: THREE.Vector3, facing: number): void {
    this.active = true;
    this.object.visible = true;
    this.collider.setEnabled(true);
    this.body.setTranslation({ x: feet.x, y: feet.y + FOOT_OFFSET, z: feet.z }, true);
    this.currPos.copy(feet);
    this.prevPos.copy(feet);
    this.facing = facing;
    this.grounded = false;
  }
}
