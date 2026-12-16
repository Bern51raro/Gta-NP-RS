import * as THREE from 'three';
import { loadGLTF } from '../core/assets';

export const CHARACTER_MODEL = 'models/characters/soldier.glb';

type Clip = 'Idle' | 'Walk' | 'Run';

/**
 * Modelo do personagem com animações misturadas pela velocidade:
 * parado → andando → correndo, sem cortes bruscos.
 * Qualquer modelo com esqueleto do Mixamo e clipes Idle/Walk/Run funciona.
 */
export class CharacterModel {
  readonly object: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<Clip, THREE.AnimationAction>;
  private weights: Record<Clip, number> = { Idle: 1, Walk: 0, Run: 0 };

  private constructor(scene: THREE.Object3D, clips: THREE.AnimationClip[]) {
    // Modelos do Mixamo exportados olham para -Z; o jogo usa +Z como frente.
    scene.rotation.y = Math.PI;
    this.object = new THREE.Group().add(scene);
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        // Malhas com esqueleto mudam de forma; evita sumirem na borda da tela
        o.frustumCulled = false;
      }
    });
    this.mixer = new THREE.AnimationMixer(scene);
    const get = (name: Clip) => {
      const clip = THREE.AnimationClip.findByName(clips, name);
      if (!clip) throw new Error(`Animação ${name} não encontrada no personagem`);
      const a = this.mixer.clipAction(clip);
      a.play();
      return a;
    };
    this.actions = { Idle: get('Idle'), Walk: get('Walk'), Run: get('Run') };
    this.apply();
  }

  static async load(path = CHARACTER_MODEL): Promise<CharacterModel> {
    const gltf = await loadGLTF(path);
    // SkeletonUtils.clone seria necessário para vários pedestres; o jogador é um só.
    return new CharacterModel(gltf.scene, gltf.animations);
  }

  /** speed em m/s; walkSpeed e runSpeed vêm do controlador do jogador. */
  update(dt: number, speed: number, grounded: boolean, walkSpeed: number, runSpeed: number): void {
    let target: Record<Clip, number>;
    if (!grounded || speed < 0.2) target = { Idle: 1, Walk: 0, Run: 0 };
    else if (speed <= walkSpeed) {
      const t = speed / walkSpeed;
      target = { Idle: 1 - t, Walk: t, Run: 0 };
    } else {
      const t = Math.min((speed - walkSpeed) / (runSpeed - walkSpeed), 1);
      target = { Idle: 0, Walk: 1 - t, Run: t };
    }
    const k = 1 - Math.exp(-10 * dt);
    for (const c of Object.keys(target) as Clip[]) this.weights[c] += (target[c] - this.weights[c]) * k;
    // Ajusta a cadência das pernas à velocidade real para os pés não "patinarem"
    this.actions.Walk.timeScale = THREE.MathUtils.clamp(speed / walkSpeed, 0.6, 1.4);
    this.actions.Run.timeScale = THREE.MathUtils.clamp(speed / runSpeed, 0.7, 1.2);
    this.apply();
    this.mixer.update(dt);
  }

  private apply(): void {
    for (const c of Object.keys(this.actions) as Clip[]) this.actions[c].setEffectiveWeight(this.weights[c]);
  }
}
