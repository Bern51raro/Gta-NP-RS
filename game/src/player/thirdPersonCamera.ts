import * as THREE from 'three';
import type { Collider } from '@dimforge/rapier3d-compat';
import type { Physics } from '../physics/physics';

const SENSITIVITY = 0.0025;
const MIN_PITCH = THREE.MathUtils.degToRad(-35);
const MAX_PITCH = THREE.MathUtils.degToRad(70);
/** Depois de quanto tempo sem mexer o mouse a câmera volta para trás do carro. */
const AUTO_FOLLOW_DELAY = 1.2;

export interface CameraProfile {
  distance: number;
  pivotHeight: number;
  /** Deslocamento lateral ("por cima do ombro"). */
  shoulder: number;
  fov: number;
}

export const ON_FOOT: CameraProfile = { distance: 3.6, pivotHeight: 1.55, shoulder: 0.55, fov: 60 };
export const IN_CAR: CameraProfile = { distance: 7.5, pivotHeight: 1.7, shoulder: 0, fov: 65 };

/**
 * Câmera em terceira pessoa que orbita o alvo com o mouse e se aproxima
 * quando há uma parede no caminho (não atravessa prédios).
 * No carro, volta sozinha para trás dele quando o mouse fica parado.
 */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = THREE.MathUtils.degToRad(12);
  private profile: CameraProfile = { ...ON_FOOT };
  private target: CameraProfile = ON_FOOT;
  private currentDistance = ON_FOOT.distance;
  private sinceMouse = 0;
  private readonly pivot = new THREE.Vector3();
  private readonly smoothedTarget = new THREE.Vector3();
  private hasTarget = false;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly physics: Physics,
  ) {}

  setProfile(p: CameraProfile): void {
    this.target = p;
  }

  addMouse(dx: number, dy: number): void {
    if (dx || dy) this.sinceMouse = 0;
    this.yaw -= dx * SENSITIVITY;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * SENSITIVITY, MIN_PITCH, MAX_PITCH);
  }

  /**
   * `followYaw`: direção para onde a câmera deve voltar sozinha (o carro), ou null a pé.
   * `ignore`: colisores que o raio da câmera deve ignorar (o próprio jogador ou carro).
   */
  update(target: THREE.Vector3, dt: number, ignore: Collider, followYaw: number | null = null): void {
    // Transição suave entre perfis (a pé / no carro)
    const k = 1 - Math.exp(-5 * dt);
    for (const key of ['distance', 'pivotHeight', 'shoulder', 'fov'] as const) {
      this.profile[key] += (this.target[key] - this.profile[key]) * k;
    }
    if (Math.abs(this.camera.fov - this.profile.fov) > 0.01) {
      this.camera.fov = this.profile.fov;
      this.camera.updateProjectionMatrix();
    }

    this.sinceMouse += dt;
    if (followYaw !== null && this.sinceMouse > AUTO_FOLLOW_DELAY) {
      // A câmera fica atrás: yaw da câmera = direção do carro + 180°
      const desired = followYaw + Math.PI;
      const delta = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
      this.yaw += delta * (1 - Math.exp(-3 * dt));
      this.pitch += (THREE.MathUtils.degToRad(10) - this.pitch) * (1 - Math.exp(-2 * dt));
    }

    // Segue o alvo com leve atraso (dá sensação de velocidade no carro)
    if (!this.hasTarget) {
      this.smoothedTarget.copy(target);
      this.hasTarget = true;
    } else {
      this.smoothedTarget.lerp(target, 1 - Math.exp(-(followYaw !== null ? 12 : 30) * dt));
    }

    const p = this.profile;
    this.pivot.set(this.smoothedTarget.x, this.smoothedTarget.y + p.pivotHeight, this.smoothedTarget.z);
    this.pivot.x += Math.cos(this.yaw) * p.shoulder;
    this.pivot.z += -Math.sin(this.yaw) * p.shoulder;

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );

    const R = this.physics.rapier;
    const ray = new R.Ray(this.pivot, dir);
    const hit = this.physics.world.castRay(ray, p.distance, true, undefined, undefined, ignore);
    const wanted = hit ? Math.max(0.6, hit.timeOfImpact - 0.25) : p.distance;
    this.currentDistance =
      wanted < this.currentDistance ? wanted : THREE.MathUtils.lerp(this.currentDistance, wanted, 1 - Math.exp(-4 * dt));

    this.camera.position.copy(this.pivot).addScaledVector(dir, this.currentDistance);
    this.camera.lookAt(this.pivot);
  }
}
