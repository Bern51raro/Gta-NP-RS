import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import { loadGLTF } from '../core/assets';
import type { VehicleSpec } from './specs';
import { VehiclePhysics, type DriveInput, type Vec3 } from './vehiclePhysics';

const WHEEL_KEYS = ['fl', 'fr', 'rl', 'rr'] as const;
const _q = new THREE.Quaternion();
/** Variação de velocidade (m/s) num passo que já conta como batida */
const LIMITE_BATIDA = 4.5;
/** Pontos de vida perdidos por m/s acima do limite */
const DANO_POR_MS = 4;

/**
 * Um carro no mundo: física (VehiclePhysics) + modelo 3D.
 * As rodas do modelo são separadas e giram, esterçam e sobem com a suspensão.
 */
export class Vehicle {
  readonly object = new THREE.Group();
  readonly physics: VehiclePhysics;
  private readonly wheels: { steer: THREE.Group; spin: THREE.Group }[] = [];
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly prevRot = new THREE.Quaternion();
  private readonly currRot = new THREE.Quaternion();
  private readonly wheelCenters: Vec3[];
  /** Saúde do carro (0..100). Em 0 o motor morre. */
  vida = 100;
  /** Materiais da lataria (para pintar na oficina) */
  private readonly lataria: THREE.MeshStandardMaterial[] = [];
  private readonly vAntes = new THREE.Vector3();
  private readonly pAntes = new THREE.Vector3();
  private primeiroPasso = true;
  /** Chamado quando o carro leva dano (valor do dano) */
  onDano: (dano: number) => void = () => {};

  private constructor(physics: Physics, readonly spec: VehicleSpec, model: THREE.Object3D, position: Vec3, yaw: number) {
    const body = new THREE.Group();
    body.add(model);
    if (spec.modeloOlhaParaMenosZ) model.rotation.y = Math.PI;
    this.object.add(body);
    model.updateMatrixWorld(true);

    // Separa cada roda: pivô de esterço > pivô de giro > malha original
    this.wheelCenters = [];
    for (const key of WHEEL_KEYS) {
      const node = model.getObjectByName(spec.rodas[key]);
      if (!node) throw new Error(`Roda ${spec.rodas[key]} não encontrada em ${spec.modelo}`);
      const center = new THREE.Vector3();
      node.getWorldPosition(center);
      this.wheelCenters.push({ x: center.x, y: center.y, z: center.z });
      const steer = new THREE.Group();
      const spin = new THREE.Group();
      steer.position.copy(center);
      node.getWorldQuaternion(_q);
      node.removeFromParent();
      node.position.set(0, 0, 0);
      node.quaternion.copy(_q);
      spin.add(node);
      steer.add(spin);
      this.object.add(steer);
      this.wheels.push({ steer, spin });
    }

    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      if (!spec.materialLataria) return;
      // cada carro tem a sua cópia do material da lataria (a oficina pinta só este)
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const novos = mats.map((m) => {
        if (m.name !== spec.materialLataria) return m;
        const c = (m as THREE.MeshStandardMaterial).clone();
        this.lataria.push(c);
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? novos : novos[0];
    });
    this.wheels.forEach((w) => w.spin.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : null)));

    this.physics = new VehiclePhysics(physics, spec, this.wheelCenters, position, yaw);
    this.capture();
    this.prevPos.copy(this.currPos);
    this.prevRot.copy(this.currRot);
    this.syncVisual(1);
  }

  static async create(physics: Physics, spec: VehicleSpec, position: Vec3, yaw = 0, color?: THREE.ColorRepresentation): Promise<Vehicle> {
    const gltf = await loadGLTF(spec.modelo);
    const model = gltf.scene.clone(true);
    const v = new Vehicle(physics, spec, model, position, yaw);
    if (color !== undefined) v.pintar(color);
    return v;
  }

  /** Cor atual da lataria (hex) */
  get cor(): number {
    return this.lataria[0]?.color.getHex() ?? 0xffffff;
  }

  pintar(cor: THREE.ColorRepresentation): void {
    for (const m of this.lataria) m.color.set(cor);
  }

  consertar(): void {
    this.vida = 100;
  }

  get motorMorto(): boolean {
    return this.vida <= 0;
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  /** Para onde o carro aponta, em radianos (0 = +Z). */
  get yaw(): number {
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(this.object.quaternion);
    return Math.atan2(f.x, f.z);
  }

  get speedKmh(): number {
    return this.physics.forwardSpeed * 3.6;
  }

  /** Ponto ao lado da porta do motorista (lado esquerdo = +X). */
  doorPosition(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(this.physics.spec.caixa[0] + 0.7, 0, 0.3).applyQuaternion(this.object.quaternion).add(this.object.position);
  }

  private capture(): void {
    const t = this.physics.body.translation();
    const r = this.physics.body.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currRot.set(r.x, r.y, r.z, r.w);
  }

  fixedUpdate(dt: number, input: DriveInput): void {
    // motor fundido: não acelera mais
    this.physics.fixedUpdate(dt, this.vida > 0 ? input : { ...input, acelerador: 0 });
  }

  /** Chamar depois do passo de física. */
  afterPhysics(): void {
    this.prevPos.copy(this.currPos);
    this.prevRot.copy(this.currRot);
    this.capture();
    // Dano: mudança brusca de velocidade num passo só (batida). Teleportes não contam.
    const v = this.physics.body.linvel();
    const dv = Math.hypot(v.x - this.vAntes.x, v.y - this.vAntes.y, v.z - this.vAntes.z);
    const pulou = this.currPos.distanceTo(this.pAntes) > 3;
    if (!this.primeiroPasso && !pulou && dv > LIMITE_BATIDA && this.vida > 0) {
      const dano = Math.min(this.vida, (dv - LIMITE_BATIDA) * DANO_POR_MS);
      this.vida -= dano;
      this.onDano(dano);
    }
    this.primeiroPasso = false;
    this.vAntes.set(v.x, v.y, v.z);
    this.pAntes.copy(this.currPos);
  }

  /** Ponto do motor (frente do carro), para a fumaça. */
  motorPosition(target = new THREE.Vector3()): THREE.Vector3 {
    const [, hy, hz] = this.spec.caixa;
    return target.set(0, this.spec.alturaCaixa + hy * 0.8, hz * 0.7).applyQuaternion(this.object.quaternion).add(this.object.position);
  }

  syncVisual(alpha: number): void {
    this.object.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.object.quaternion.slerpQuaternions(this.prevRot, this.currRot, alpha);
    const c = this.physics.controller;
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const rest = this.physics.spec.suspensaoRepouso;
      const len = c.wheelSuspensionLength(i) ?? rest;
      w.steer.position.y = this.wheelCenters[i].y + (rest - len);
      w.steer.rotation.y = c.wheelSteering(i) ?? 0;
      w.spin.rotation.x = c.wheelRotation(i) ?? 0;
    }
  }
}
