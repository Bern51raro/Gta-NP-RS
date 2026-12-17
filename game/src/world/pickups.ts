import * as THREE from 'three';
import { loadGLTF } from '../core/assets';
import { ARMAS, type WeaponId } from '../combat/weapons';
import type { RoadGraph } from '../ai/roadGraph';

export type TipoPickup = WeaponId | 'colete' | 'vida';

interface Pickup {
  tipo: TipoPickup;
  /** Munição (armas) ou pontos (vida, colete) */
  qtd: number;
  pos: THREE.Vector3;
  obj: THREE.Object3D;
  /** Some depois de pego; volta depois de `volta` segundos (0 = não volta) */
  volta: number;
  ate: number;
}

/** O que dá para achar pela cidade, com o peso no sorteio. */
const SORTEIO: [TipoPickup, number, number][] = [
  // tipo, peso, quantidade
  ['faca', 10, 0],
  ['revolver', 12, 18],
  ['pistola', 12, 30],
  ['submetralhadora', 10, 90],
  ['escopeta', 7, 16],
  ['fuzil', 5, 90],
  ['sniper', 4, 15],
  ['colete', 10, 50],
  ['vida', 10, 50],
];

const NOMES: Record<'colete' | 'vida', string> = { colete: 'Colete', vida: 'Kit de primeiros socorros' };

/**
 * Armas, coletes e kits de vida espalhados pela cidade (voltam depois de um
 * tempo) e armas que os policiais derrubam.
 */
export class Pickups {
  readonly lista: Pickup[] = [];
  private t = 0;
  private seed = 777;
  private readonly modelos = new Map<string, THREE.Object3D>();

  constructor(private readonly scene: THREE.Scene) {}

  private rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);

  /** Espalha os itens pelas calçadas, a até `raio` m do centro. */
  async load(calcadas: RoadGraph, centro: { x: number; z: number }, raio = 900, quantos = 34): Promise<void> {
    for (const id of Object.keys(ARMAS) as WeaponId[]) {
      const m = ARMAS[id].modelo;
      if (m) this.modelos.set(id, (await loadGLTF(m)).scene);
    }
    this.modelos.set('colete', this.caixa(0x2a4f8a, 'C'));
    this.modelos.set('vida', this.caixa(0xe8e8e8, '+', '#d22'));
    const total = SORTEIO.reduce((a, [, w]) => a + w, 0);
    const usados: THREE.Vector3[] = [];
    const s = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
    for (let tent = 0; tent < quantos * 30 && usados.length < quantos; tent++) {
      const e = Math.floor(this.rnd() * calcadas.edges.length);
      const edge = calcadas.edges[e];
      calcadas.sample(e, this.rnd() * edge.comprimento, s);
      const d = Math.hypot(s.x - centro.x, s.z - centro.z);
      if (d > raio || (usados.length < 4 && d > 250)) continue; // os primeiros ficam perto do começo
      const p = new THREE.Vector3(s.x, s.y, s.z);
      if (usados.some((u) => u.distanceTo(p) < 70)) continue;
      usados.push(p);
      let x = this.rnd() * total;
      let tipo: TipoPickup = 'vida';
      let qtd = 50;
      for (const [t, w, q] of SORTEIO) if ((x -= w) < 0) {
        tipo = t;
        qtd = q;
        break;
      }
      this.add(tipo, qtd, p, 120);
    }
  }

  private caixa(cor: number, letra: string, corLetra = '#fff'): THREE.Object3D {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#' + cor.toString(16).padStart(6, '0');
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = corLetra;
    g.font = 'bold 48px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letra, 32, 36);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.4), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  }

  private add(tipo: TipoPickup, qtd: number, pos: THREE.Vector3, volta: number): void {
    const g = new THREE.Group();
    const base = this.modelos.get(tipo);
    if (base) {
      const m = base.clone(true);
      // armas maiores na mão do jogo parecem pequenas no chão: aumenta um pouco
      m.scale.setScalar(tipo === 'colete' || tipo === 'vida' ? 1 : 1.8);
      m.rotation.x = tipo === 'colete' || tipo === 'vida' ? 0 : -0.3;
      g.add(m);
    }
    // anel brilhante no chão
    const cor = tipo === 'vida' ? 0x6cff6c : tipo === 'colete' ? 0x5aa0ff : 0xffd23a;
    const anel = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 6, 24), new THREE.MeshBasicMaterial({ color: cor, transparent: true, opacity: 0.8 }));
    anel.rotation.x = -Math.PI / 2;
    anel.position.y = -0.55;
    g.add(anel);
    g.position.copy(pos).setY(pos.y + 0.75);
    this.scene.add(g);
    this.lista.push({ tipo, qtd, pos: pos.clone(), obj: g, volta, ate: 0 });
  }

  /** Um policial morto derruba a pistola. */
  drop(pos: THREE.Vector3, tipo: TipoPickup, qtd: number): void {
    this.add(tipo, qtd, pos, 0);
  }

  nome(tipo: TipoPickup): string {
    return tipo === 'colete' || tipo === 'vida' ? NOMES[tipo] : ARMAS[tipo].nome;
  }

  /**
   * Passo: gira os itens e devolve o que o jogador pegou agora (a até 1,4 m).
   * `quer(tipo)` diz se ele precisa do item (vida cheia não pega o kit).
   */
  update(dt: number, jogador: THREE.Vector3 | null, quer: (t: TipoPickup) => boolean): { tipo: TipoPickup; qtd: number }[] {
    this.t += dt;
    const pegos: { tipo: TipoPickup; qtd: number }[] = [];
    for (const p of [...this.lista]) {
      if (p.ate > 0) {
        if (this.t >= p.ate) {
          p.ate = 0;
          p.obj.visible = true;
        }
        continue;
      }
      p.obj.rotation.y += dt * 1.8;
      p.obj.position.y = p.pos.y + 0.75 + Math.sin(this.t * 2.5 + p.pos.x) * 0.08;
      if (!jogador || Math.hypot(jogador.x - p.pos.x, jogador.z - p.pos.z) > 1.4 || Math.abs(jogador.y - p.pos.y) > 2.2) continue;
      if (!quer(p.tipo)) continue;
      pegos.push({ tipo: p.tipo, qtd: p.qtd });
      if (p.volta > 0) {
        p.ate = this.t + p.volta;
        p.obj.visible = false;
      } else {
        this.scene.remove(p.obj);
        this.lista.splice(this.lista.indexOf(p), 1);
      }
    }
    return pegos;
  }
}
