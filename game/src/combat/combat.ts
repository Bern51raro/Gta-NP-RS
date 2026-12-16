import * as THREE from 'three';
import type { Collider } from '@dimforge/rapier3d-compat';
import type { Physics } from '../physics/physics';
import { events } from '../core/events';
import type { WeaponDef } from './weapons';

export type Autor = 'jogador' | 'policia';

/** Qualquer pessoa que pode levar tiro (pedestre, policial, atendente, jogador). */
export interface Target {
  tipo: 'civil' | 'policial' | 'jogador';
  readonly vivo: boolean;
  /** Posição dos pés */
  readonly pos: THREE.Vector3;
  altura: number;
  raio: number;
  /** Aplica dano; `de` é a posição de quem atirou. */
  ferir(dano: number, de: THREE.Vector3, autor: Autor): void;
}

/** Distância ao longo do raio até a cápsula vertical, ou null. */
export function rayCapsule(o: THREE.Vector3, d: THREE.Vector3, foot: THREE.Vector3, altura: number, raio: number, maxT: number): number | null {
  // aproxima a cápsula por um cilindro vertical: primeiro no plano XZ
  const ox = o.x - foot.x, oz = o.z - foot.z;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-8) return null;
  const b = 2 * (ox * d.x + oz * d.z);
  const c = ox * ox + oz * oz - raio * raio;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t < 0 || t > maxT) continue;
    const y = o.y + d.y * t;
    if (y >= foot.y && y <= foot.y + altura) return t;
  }
  return null;
}

// ------------------------------------------------------------------ efeitos
function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Fx {
  obj: THREE.Object3D;
  vida: number;
  total: number;
  cresce: number;
}

/** Clarão do cano, rastro da bala e poeira no impacto. */
export class Effects {
  private readonly ativos: Fx[] = [];
  private readonly tex = glowTexture();
  private readonly luz = new THREE.PointLight(0xffc070, 0, 10, 2);
  private luzVida = 0;
  private readonly matRastro = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.8 });

  constructor(private readonly scene: THREE.Scene) {
    // uma luz só, sempre na cena (ligar e desligar luzes recompila os shaders)
    scene.add(this.luz);
  }

  flash(at: THREE.Vector3): void {
    const m = new THREE.SpriteMaterial({ map: this.tex, color: 0xffd080, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const s = new THREE.Sprite(m);
    s.position.copy(at);
    s.scale.setScalar(0.45);
    this.scene.add(s);
    this.ativos.push({ obj: s, vida: 0.06, total: 0.06, cresce: 0 });
    this.luz.position.copy(at);
    this.luz.intensity = 6;
    this.luzVida = 0.06;
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3): void {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, this.matRastro.clone());
    this.scene.add(l);
    this.ativos.push({ obj: l, vida: 0.05, total: 0.05, cresce: 0 });
  }

  impact(at: THREE.Vector3, sangue = false): void {
    const m = new THREE.SpriteMaterial({ map: this.tex, color: sangue ? 0x8a1010 : 0xb8b0a0, depthWrite: false, transparent: true, opacity: 0.9 });
    const s = new THREE.Sprite(m);
    s.position.copy(at);
    s.scale.setScalar(0.25);
    this.scene.add(s);
    this.ativos.push({ obj: s, vida: 0.35, total: 0.35, cresce: 1.6 });
  }

  update(dt: number): void {
    if (this.luzVida > 0) {
      this.luzVida -= dt;
      if (this.luzVida <= 0) this.luz.intensity = 0;
    }
    for (let i = this.ativos.length - 1; i >= 0; i--) {
      const f = this.ativos[i];
      f.vida -= dt;
      const mat = (f.obj as THREE.Sprite | THREE.Line).material as THREE.Material & { opacity: number };
      mat.opacity = Math.max(0, f.vida / f.total);
      if (f.cresce) f.obj.scale.multiplyScalar(1 + f.cresce * dt);
      if (f.vida <= 0) {
        this.scene.remove(f.obj);
        mat.dispose();
        if ((f.obj as THREE.Line).isLine) (f.obj as THREE.Line).geometry.dispose();
        this.ativos.splice(i, 1);
      }
    }
  }
}

// ------------------------------------------------------------------ tiros
export interface ShotResult {
  alvo: Target | null;
  ponto: THREE.Vector3;
}

/**
 * Tiros por raio (hitscan). O raio para no primeiro colisor do mundo
 * (prédio, chão, carro) ou na primeira pessoa no caminho.
 */
export class Combat {
  readonly fx: Effects;
  /** Quem pode levar tiro agora; preenchido pelo main a cada quadro. */
  targets: () => Iterable<Target> = () => [];
  private readonly tmpDir = new THREE.Vector3();

  constructor(
    private readonly physics: Physics,
    scene: THREE.Scene,
  ) {
    this.fx = new Effects(scene);
  }

  /** Distância livre até o mundo (ignora um colisor, ex.: quem atira). */
  worldDistance(origin: THREE.Vector3, dir: THREE.Vector3, max: number, ignore: Collider | null): number {
    const R = this.physics.rapier;
    const hit = this.physics.world.castRay(new R.Ray(origin, dir), max, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore ?? undefined);
    return hit ? hit.timeOfImpact : max;
  }

  /** Há linha de visão entre dois pontos? */
  canSee(a: THREE.Vector3, b: THREE.Vector3, ignore: Collider | null, ignore2: Collider | null = null): boolean {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    if (len < 1e-3) return true;
    d.divideScalar(len);
    const R = this.physics.rapier;
    const hit = this.physics.world.castRay(new R.Ray(a, d), len - 0.3, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore ?? undefined, undefined, (c) => c !== ignore2);
    return !hit;
  }

  /**
   * Dispara a arma de `origin` (olho/cano) na direção `dir`.
   * `muzzle` é só para o efeito visual (de onde sai o rastro).
   */
  fire(origin: THREE.Vector3, dir: THREE.Vector3, def: WeaponDef, autor: Autor, ignore: Collider | null, self: Target | null, muzzle?: THREE.Vector3): ShotResult[] {
    const out: ShotResult[] = [];
    if (def.id === 'soco') return this.punch(origin, dir, def, autor, self);
    if (muzzle) this.fx.flash(muzzle);
    for (let k = 0; k < def.projeteis; k++) {
      const d = this.tmpDir.copy(dir);
      if (def.dispersao > 0) {
        d.x += (Math.random() - 0.5) * 2 * def.dispersao;
        d.y += (Math.random() - 0.5) * 2 * def.dispersao;
        d.z += (Math.random() - 0.5) * 2 * def.dispersao;
        d.normalize();
      }
      let tMax = this.worldDistance(origin, d, def.alcance, ignore);
      let alvo: Target | null = null;
      for (const t of this.targets()) {
        if (t === self || !t.vivo) continue;
        const hit = rayCapsule(origin, d, t.pos, t.altura, t.raio, tMax + 0.4);
        if (hit !== null && (hit < tMax + 0.4)) {
          tMax = Math.min(tMax, hit);
          alvo = t;
        }
      }
      const ponto = origin.clone().addScaledVector(d, tMax);
      if (alvo) {
        // cabeça vale mais
        const naCabeca = alvo.tipo !== 'jogador' && ponto.y > alvo.pos.y + alvo.altura * 0.85;
        alvo.ferir(def.dano * (naCabeca ? 2.2 : 1), origin, autor);
      }
      if (tMax < def.alcance - 0.01) this.fx.impact(ponto, !!alvo);
      this.fx.tracer(muzzle ?? origin, ponto);
      out.push({ alvo, ponto });
    }
    events.emit('tiro_disparado', { x: origin.x, y: origin.y, z: origin.z, autor, arma: def.id });
    return out;
  }

  private punch(origin: THREE.Vector3, dir: THREE.Vector3, def: WeaponDef, autor: Autor, self: Target | null): ShotResult[] {
    let best: Target | null = null;
    let bestD = def.alcance + 0.4;
    for (const t of this.targets()) {
      if (t === self || !t.vivo) continue;
      const dx = t.pos.x - origin.x, dz = t.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > bestD || Math.abs(t.pos.y + 1 - origin.y) > 1.5) continue;
      const cos = (dx * dir.x + dz * dir.z) / ((d || 1) * (Math.hypot(dir.x, dir.z) || 1));
      if (cos < 0.5) continue;
      best = t;
      bestD = d;
    }
    if (best) best.ferir(def.dano, origin, autor);
    return [{ alvo: best, ponto: best ? best.pos.clone() : origin.clone() }];
  }

  update(dt: number): void {
    this.fx.update(dt);
  }
}
