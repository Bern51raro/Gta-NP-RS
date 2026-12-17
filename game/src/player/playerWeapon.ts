import * as THREE from 'three';
import { loadGLTF } from '../core/assets';
import { ARMAS, ORDEM, type WeaponId } from '../combat/weapons';

/**
 * A arma na mão do jogador. Não fica presa ao osso: a cada quadro vai para
 * a posição da mão e aponta para a mira (ou para baixo, andando).
 */
export class PlayerWeapon {
  readonly object = new THREE.Group();
  private readonly modelos = new Map<WeaponId, THREE.Object3D>();
  private readonly bocas = new Map<WeaponId, THREE.Object3D>();
  private atual: WeaponId = 'soco';

  static async create(scene: THREE.Scene): Promise<PlayerWeapon> {
    const w = new PlayerWeapon();
    for (const id of ORDEM.filter((w) => ARMAS[w].modelo)) {
      const g = (await loadGLTF(ARMAS[id].modelo!)).scene.clone(true);
      g.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : null));
      g.visible = false;
      w.object.add(g);
      w.modelos.set(id, g);
      const b = g.getObjectByName('boca');
      if (b) w.bocas.set(id, b);
    }
    scene.add(w.object);
    return w;
  }

  set(id: WeaponId): void {
    if (id === this.atual) return;
    this.atual = id;
    for (const [k, m] of this.modelos) m.visible = k === id;
  }

  /** Coloca a arma na mão, apontando para `dir` (ou caída para frente). */
  update(mao: THREE.Vector3, facingYaw: number, dir: THREE.Vector3 | null, visivel: boolean): void {
    this.object.visible = visivel && !!ARMAS[this.atual].modelo;
    if (!this.object.visible) return;
    this.object.position.copy(mao);
    const d = dir ?? new THREE.Vector3(Math.sin(facingYaw) * 0.5, -0.86, Math.cos(facingYaw) * 0.5);
    this.object.lookAt(mao.clone().add(d));
    // armas longas ficam um pouco à frente da mão (a mão segura o cabo)
    if (this.atual !== 'pistola') this.object.position.addScaledVector(d, -0.05);
  }

  /** Ponta do cano no mundo (para o clarão e o rastro). */
  muzzle(target = new THREE.Vector3()): THREE.Vector3 {
    const b = this.bocas.get(this.atual);
    return b ? b.getWorldPosition(target) : this.object.getWorldPosition(target);
  }
}
