import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import { loadGLTF } from '../core/assets';
import type { VehicleSpec } from './specs';
import { VehiclePhysics, type DriveInput, type Vec3 } from './vehiclePhysics';

const WHEEL_KEYS = ['fl', 'fr', 'rl', 'rr'] as const;
const _q = new THREE.Quaternion();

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
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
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
    if (color !== undefined && spec.materialLataria) {
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mesh.material = mats.map((m) => {
          if (m.name !== spec.materialLataria) return m;
          const c = (m as THREE.MeshStandardMaterial).clone();
          c.color.set(color);
          return c;
        }) as THREE.Material[];
        if (mats.length === 1) mesh.material = (mesh.material as THREE.Material[])[0];
      });
    }
    return new Vehicle(physics, spec, model, position, yaw);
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
    this.physics.fixedUpdate(dt, input);
  }

  /** Chamar depois do passo de física. */
  afterPhysics(): void {
    this.prevPos.copy(this.currPos);
    this.prevRot.copy(this.currRot);
    this.capture();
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
