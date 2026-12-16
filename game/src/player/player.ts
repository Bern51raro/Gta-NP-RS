import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import type { Input } from '../core/input';
import { events } from '../core/events';

const WALK_SPEED = 3.2; // m/s
const RUN_SPEED = 7.0; // m/s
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
 * O visual é provisório até chegarem os modelos com animação do Mixamo.
 */
export class Player {
  readonly object = new THREE.Group();
  readonly collider;
  private readonly body;
  private readonly controller;

  private velocity = new THREE.Vector3();
  private grounded = false;
  private facing = Math.PI; // começa de costas para a câmera
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();

  constructor(
    physics: Physics,
    scene: THREE.Scene,
    spawn: THREE.Vector3,
  ) {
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

    this.object.add(buildPlaceholderModel());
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
    const targetSpeed = input.isDown('correr') ? RUN_SPEED : WALK_SPEED;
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
    if (this.speed > 0.3) {
      const desiredFacing = Math.atan2(this.velocity.x, this.velocity.z);
      let delta = desiredFacing - this.facing;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.facing += delta * (1 - Math.exp(-TURN_RATE * dt));
    }

    // Caiu do mundo: volta para o ponto inicial
    if (next.y < -50) {
      this.body.setTranslation({ x: 0, y: 2, z: 0 }, true);
      this.currPos.set(0, 2 - FOOT_OFFSET, 0);
      this.prevPos.copy(this.currPos);
      this.velocity.set(0, 0, 0);
    }
  }

  /** Interpola entre os dois últimos passos de física para um movimento liso. */
  syncVisual(alpha: number, time: number): void {
    this.object.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.object.rotation.y = this.facing;
    // Balanço simples de caminhada, até chegarem as animações
    const bob = this.grounded ? Math.sin(time * (this.speed > 4 ? 14 : 9)) * Math.min(this.speed / RUN_SPEED, 1) * 0.06 : 0;
    this.object.children[0].position.y = Math.abs(bob);
  }
}

function buildPlaceholderModel(): THREE.Object3D {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xe0b48f, roughness: 0.7 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0x2f6db5, roughness: 0.8 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.9 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.5, 6, 12), shirt);
  torso.position.y = 1.2;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), skin);
  head.position.y = 1.72;
  const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 6, 12), pants);
  legs.position.y = 0.5;
  // Nariz para mostrar a frente (+Z)
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.1), skin);
  nose.position.set(0, 1.72, 0.18);

  for (const m of [torso, head, legs, nose]) {
    m.castShadow = true;
    g.add(m);
  }
  return g;
}
