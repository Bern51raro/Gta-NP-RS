import * as THREE from 'three';
import { loadGLTF } from '../core/assets';

export const CHARACTER_MODEL = 'models/characters/protagonista.glb';

type Clip = 'Idle' | 'Walk' | 'Run';

/**
 * Modelo do personagem com animações misturadas pela velocidade:
 * parado → andando → correndo, sem cortes bruscos.
 * Funciona com o esqueleto do Mixamo ou com o dos pedestres feitos no Blender
 * (o protagonista), desde que tenha os clipes Idle/Walk/Run.
 */
export class CharacterModel {
  readonly object: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<Clip, THREE.AnimationAction>;
  private weights: Record<Clip, number> = { Idle: 1, Walk: 0, Run: 0 };
  /** Direção da mira no mundo; com valor, os braços apontam a arma para lá. */
  aimDir: THREE.Vector3 | null = null;
  private readonly bones: Record<string, THREE.Bone | undefined> = {};
  private readonly rest = new Map<THREE.Bone, THREE.Quaternion>();

  private constructor(scene: THREE.Object3D, clips: THREE.AnimationClip[]) {
    const mixamo = !!scene.getObjectByName('mixamorigHips');
    // Modelos do Mixamo exportados olham para -Z; o jogo usa +Z como frente.
    if (mixamo) scene.rotation.y = Math.PI;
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
    // ossos dos braços para a pose de mira (nomes do Mixamo ou do nosso esqueleto)
    const NOSSO: Record<string, string> = { RightArm: 'upperarmR', RightForeArm: 'forearmR', RightHand: 'handR', LeftArm: 'upperarmL', LeftForeArm: 'forearmL', LeftHand: 'handL' };
    for (const n of ['RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm', 'LeftHand']) {
      const b = scene.getObjectByName(mixamo ? 'mixamorig' + n : NOSSO[n]) as THREE.Bone | undefined;
      this.bones[n] = b;
      if (b) this.rest.set(b, b.quaternion.clone());
    }
  }

  /** Posição da mão direita no mundo (onde fica a arma). */
  handPosition(target = new THREE.Vector3()): THREE.Vector3 {
    const h = this.bones.RightHand;
    return h ? h.localToWorld(target.set(0, 0.05, 0)) : this.object.getWorldPosition(target).setY(target.y + 1.1);
  }

  /** Aponta o osso para uma direção do mundo (o eixo +Y do osso segue o osso). */
  private point(bone: THREE.Bone | undefined, dir: THREE.Vector3): void {
    if (!bone?.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const wq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    bone.quaternion.copy(pq.invert().multiply(wq));
  }

  private applyAim(): void {
    const d = this.aimDir;
    if (!d) return;
    const b = this.bones;
    this.point(b.RightArm, d);
    const lado = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
    this.point(b.LeftArm, d.clone().addScaledVector(lado, 0.55).normalize());
    for (const n of ['RightForeArm', 'LeftForeArm', 'RightHand']) {
      const bone = b[n];
      if (bone) bone.quaternion.copy(this.rest.get(bone)!);
    }
    const lf = b.LeftForeArm;
    if (lf) lf.quaternion.copy(this.rest.get(lf)!);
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
    this.applyAim();
  }

  private apply(): void {
    for (const c of Object.keys(this.actions) as Clip[]) this.actions[c].setEffectiveWeight(this.weights[c]);
  }
}
