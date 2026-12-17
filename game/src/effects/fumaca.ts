import * as THREE from 'three';

/**
 * Fumaça simples (sprites que sobem, crescem e somem). Usada no motor dos
 * carros batidos e na cabine de pintura da oficina.
 */
interface Puff {
  s: THREE.Sprite;
  vida: number;
  total: number;
  vel: THREE.Vector3;
  cresce: number;
}

const MAX = 160;

function texturaFumaca(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Fumaca {
  private readonly livres: THREE.Sprite[] = [];
  private readonly ativos: Puff[] = [];
  private readonly tex = texturaFumaca();

  constructor(private readonly scene: THREE.Scene) {}

  /** Solta uma nuvem em `pos`. cor: cinza claro (vapor), escuro (motor fundindo) ou tinta. */
  emit(pos: THREE.Vector3, cor: THREE.ColorRepresentation, tamanho = 0.8, subida = 1.2, duracao = 1.6): void {
    if (this.ativos.length >= MAX) return;
    let s = this.livres.pop();
    if (!s) {
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false }));
      this.scene.add(s);
    }
    s.visible = true;
    (s.material as THREE.SpriteMaterial).color.set(cor);
    s.position.copy(pos);
    s.scale.setScalar(tamanho);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 0.6, subida * (0.7 + Math.random() * 0.6), (Math.random() - 0.5) * 0.6);
    this.ativos.push({ s, vida: duracao, total: duracao, vel, cresce: tamanho * 1.4 });
  }

  update(dt: number): void {
    for (let i = this.ativos.length - 1; i >= 0; i--) {
      const p = this.ativos[i];
      p.vida -= dt;
      if (p.vida <= 0) {
        p.s.visible = false;
        this.livres.push(p.s);
        this.ativos.splice(i, 1);
        continue;
      }
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.addScalar(p.cresce * dt);
      (p.s.material as THREE.SpriteMaterial).opacity = Math.min(1, p.vida / p.total) * 0.8;
    }
  }
}
