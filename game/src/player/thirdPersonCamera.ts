import * as THREE from 'three';
import type { Collider } from '@dimforge/rapier3d-compat';
import type { Physics } from '../physics/physics';

const SENSITIVITY = 0.0025;
const MIN_PITCH = THREE.MathUtils.degToRad(-35);
const MAX_PITCH = THREE.MathUtils.degToRad(70);
const DISTANCE = 4.5;
const SHOULDER = 0.6; // deslocamento para o lado, estilo "por cima do ombro"
const PIVOT_HEIGHT = 1.6;

/**
 * Câmera em terceira pessoa que orbita o jogador com o mouse e se aproxima
 * quando há uma parede entre ela e o jogador (não atravessa prédios).
 */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = THREE.MathUtils.degToRad(15);
  private currentDistance = DISTANCE;
  private readonly pivot = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly physics: Physics,
  ) {}

  addMouse(dx: number, dy: number): void {
    this.yaw -= dx * SENSITIVITY;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * SENSITIVITY, MIN_PITCH, MAX_PITCH);
  }

  update(target: THREE.Vector3, dt: number, ignore: Collider): void {
    this.pivot.set(target.x, target.y + PIVOT_HEIGHT, target.z);
    // Ombro direito: desloca o pivô para a direita da câmera
    this.pivot.x += Math.cos(this.yaw) * SHOULDER;
    this.pivot.z += -Math.sin(this.yaw) * SHOULDER;

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );

    // Raio do pivô até a posição desejada: se bater em algo, aproxima.
    const R = this.physics.rapier;
    const ray = new R.Ray(this.pivot, dir);
    const hit = this.physics.world.castRay(ray, DISTANCE, true, undefined, undefined, ignore);
    const wanted = hit ? Math.max(0.6, hit.timeOfImpact - 0.25) : DISTANCE;
    // Aproxima na hora (para não atravessar), afasta devagar
    this.currentDistance = wanted < this.currentDistance ? wanted : THREE.MathUtils.lerp(this.currentDistance, wanted, 1 - Math.exp(-4 * dt));

    this.desired.copy(this.pivot).addScaledVector(dir, this.currentDistance);
    this.camera.position.copy(this.desired);
    this.camera.lookAt(this.pivot);
  }
}
