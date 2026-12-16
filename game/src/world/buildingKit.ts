import * as THREE from 'three';
import { loadGLTF } from '../core/assets';
import type { CityData, Predio } from './cityData';

/**
 * Kit de prédios genéricos e árvores feito no Blender (tools/blender/gerar_kit.py).
 * Os prédios retangulares do mapa ganham um modelo do kit, esticado para caber
 * na pegada. Perto da câmera aparece o modelo; longe fica a caixa simples do
 * cityBuilder, que é bem mais leve. As árvores do kit aparecem em qualquer distância.
 *
 * Convenção dos modelos: metros, origem no centro da base, frente para +Z, largura em X.
 */
const PASTA = 'models/cidade/';
/** Igual ao CHUNK do cityBuilder: cada bloco troca de detalhe junto com as caixas simples. */
export const KIT_CHUNK = 384;
/** Até esta distância (m) do bloco o prédio aparece com o modelo detalhado. */
const DIST_DETALHE = 320;

interface Ficha {
  /** largura (X) e profundidade (Z) do modelo, em metros */
  w: number;
  d: number;
  /** altura da parede até o beiral ou laje (m) */
  parede: number;
}

const PREDIOS: Record<string, Ficha> = {
  casa_terrea: { w: 10, d: 8, parede: 3.4 },
  casa_sobrado: { w: 9, d: 9, parede: 6.4 },
  predio_apartamentos: { w: 14, d: 12, parede: 12.4 },
  predio_loja: { w: 12, d: 14, parede: 4.8 },
  predio_comercial: { w: 10, d: 12, parede: 10 },
  predio_galpao: { w: 18, d: 28, parede: 7 },
};
const ARVORES = ['arvore_comum', 'arvore_pinheiro', 'arvore_araucaria'] as const;
export type ArvoreId = (typeof ARVORES)[number];

/** Cores de toldo sorteadas por loja. */
const TOLDOS = [0xb3201a, 0x1f6b3a, 0x1d4f91, 0xd8a21c, 0x7a2a5a, 0x3a3a3a, 0xc8551c];

type Tinta = 'parede' | 'telhado' | 'toldo' | 'folha';
interface Parte {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  tinta: Tinta | null;
}
interface Instancia {
  m: THREE.Matrix4;
  cores: Partial<Record<Tinta, THREE.Color>>;
}
interface Bloco {
  i: number;
  j: number;
  /** modelo -> instâncias */
  predios: Map<string, Instancia[]>;
  arvores: Map<string, Instancia[]>;
  fundacoes: THREE.Matrix4[];
  perto?: THREE.Group;
  longe: THREE.Object3D[];
}

/** Escolhe o modelo pelo tipo do OpenStreetMap e pelo número de andares. */
export function escolherModelo(tipo: string, andares: number): string | null {
  switch (tipo) {
    case 'house':
    case 'detached':
    case 'residential':
    case 'yes':
      return andares <= 1 ? 'casa_terrea' : andares === 2 ? 'casa_sobrado' : 'predio_apartamentos';
    case 'apartments':
      return andares <= 2 ? 'casa_sobrado' : 'predio_apartamentos';
    case 'commercial':
    case 'retail':
      return andares <= 1 ? 'predio_loja' : 'predio_comercial';
    case 'industrial':
    case 'warehouse':
      return 'predio_galpao';
    default:
      return null;
  }
}

/** Pontos das ruas numa grade, para achar a rua mais próxima de cada prédio. */
class IndiceRuas {
  private cel = new Map<string, number[]>();
  constructor(
    city: CityData,
    private passo = 40,
  ) {
    for (const r of city.ruas) {
      if (r.pedestre) continue;
      const p = r.pontos;
      for (let k = 0; k < p.length / 2 - 1; k++) {
        const ax = p[k * 2], az = p[k * 2 + 1], bx = p[k * 2 + 2], bz = p[k * 2 + 3];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
        for (let s = 0; s <= n; s++) this.add(ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n);
      }
    }
  }
  private key(x: number, z: number) {
    return `${Math.floor(x / this.passo)},${Math.floor(z / this.passo)}`;
  }
  private add(x: number, z: number) {
    const k = this.key(x, z);
    let a = this.cel.get(k);
    if (!a) this.cel.set(k, (a = []));
    a.push(x, z);
  }
  /** Ponto de rua mais próximo, procurando nas células vizinhas. */
  nearest(x: number, z: number): [number, number] | null {
    const ci = Math.floor(x / this.passo), cj = Math.floor(z / this.passo);
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const a = this.cel.get(`${ci + di},${cj + dj}`);
        if (!a) continue;
        for (let k = 0; k < a.length; k += 2) {
          const d = (a[k] - x) ** 2 + (a[k + 1] - z) ** 2;
          if (d < bd) (bd = d), (best = [a[k], a[k + 1]]);
        }
      }
    return best;
  }
}

export class CityKit {
  readonly group = new THREE.Group();
  private modelos = new Map<string, Parte[]>();
  private blocos = new Map<string, Bloco>();
  private ruas: IndiceRuas | null = null;
  private fundacaoGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private fundacaoMat = new THREE.MeshStandardMaterial({ color: 0x6b6862, roughness: 0.95 });
  private tmpQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  /** quantos prédios ganharam modelo */
  predios = 0;

  /** Carrega os modelos do kit. Se algum faltar, devolve null e a cidade fica com as caixas simples. */
  static async load(): Promise<CityKit | null> {
    const ids = [...Object.keys(PREDIOS), ...ARVORES];
    try {
      const gltfs = await Promise.all(ids.map((id) => loadGLTF(`${PASTA}${id}.glb`)));
      const kit = new CityKit();
      ids.forEach((id, i) => kit.modelos.set(id, extrairPartes(gltfs[i].scene)));
      kit.group.name = 'kit_cidade';
      return kit;
    } catch (e) {
      console.warn('Kit de prédios não carregou; a cidade fica com prédios simples.', e);
      return null;
    }
  }

  setCity(city: CityData): void {
    this.ruas = new IndiceRuas(city);
  }

  private bloco(x: number, z: number): [string, Bloco] {
    const i = Math.floor(x / KIT_CHUNK), j = Math.floor(z / KIT_CHUNK);
    const key = `${i}|${j}`;
    let b = this.blocos.get(key);
    if (!b) this.blocos.set(key, (b = { i, j, predios: new Map(), arvores: new Map(), fundacoes: [], longe: [] }));
    return [key, b];
  }

  /**
   * Tenta pôr um modelo do kit no lugar do prédio. Devolve true se colocou;
   * aí a caixa simples dele vira só a versão "de longe".
   * @param base altura da base enterrada; @param gMax chão mais alto da pegada
   */
  placeBuilding(p: Predio, base: number, gMax: number, parede: THREE.Color, telhado: THREE.Color, seed: number): boolean {
    const c = p.contorno;
    if (c.length !== 8) return false;
    const andares = Math.max(1, Math.round(p.altura / 3.1));
    const id = escolherModelo(p.tipo, andares);
    if (!id) return false;
    const f = PREDIOS[id];

    // Só retângulos: lados opostos parecidos e cantos perto de 90°
    const P = [0, 1, 2, 3].map((k) => new THREE.Vector2(c[k * 2], c[k * 2 + 1]));
    const e = [0, 1, 2, 3].map((k) => P[(k + 1) % 4].clone().sub(P[k]));
    const L = e.map((v) => v.length());
    if (Math.min(...L) < 2) return false;
    if (Math.abs(L[0] - L[2]) / Math.max(L[0], L[2]) > 0.2 || Math.abs(L[1] - L[3]) / Math.max(L[1], L[3]) > 0.2) return false;
    if (Math.abs(e[0].dot(e[1])) / (L[0] * L[1]) > 0.2) return false;

    const cx = (P[0].x + P[1].x + P[2].x + P[3].x) / 4, cz = (P[0].y + P[1].y + P[2].y + P[3].y) / 4;
    // Frente = lado cuja normal aponta para a rua mais próxima
    const rua = this.ruas?.nearest(cx, cz);
    let frente = L[0] >= L[1] ? 0 : 1;
    if (rua) {
      const dir = new THREE.Vector2(rua[0] - cx, rua[1] - cz).normalize();
      let best = -Infinity;
      for (let k = 0; k < 4; k++) {
        const mid = P[k].clone().add(P[(k + 1) % 4]).multiplyScalar(0.5);
        const out = mid.sub(new THREE.Vector2(cx, cz)).normalize();
        const s = out.dot(dir);
        if (s > best) (best = s), (frente = k);
      }
    }
    const A = P[frente], B = P[(frente + 1) % 4];
    const larg = (L[frente] + L[(frente + 2) % 4]) / 2;
    const prof = (L[(frente + 1) % 4] + L[(frente + 3) % 4]) / 2;
    const mid = A.clone().add(B).multiplyScalar(0.5);
    const out = mid.sub(new THREE.Vector2(cx, cz)).normalize();
    const yaw = Math.atan2(out.x, out.y); // +Z local vira a normal da frente

    const sx = larg / f.w, sz = prof / f.d;
    if (sx < 0.45 || sx > 2.2 || sz < 0.45 || sz > 2.2) return false;
    const sy = THREE.MathUtils.clamp(p.altura / f.parede, 0.75, 1.7);

    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(cx, gMax - 0.05, cz),
      this.tmpQ.setFromAxisAngle(this.up, yaw).clone(),
      new THREE.Vector3(sx, sy, sz),
    );
    const [, b] = this.bloco(c[0], c[1]);
    let lista = b.predios.get(id);
    if (!lista) b.predios.set(id, (lista = []));
    lista.push({ m, cores: { parede, telhado, toldo: new THREE.Color(TOLDOS[seed % TOLDOS.length]) } });
    // Fundação: cobre o desnível do terreno embaixo do modelo
    if (gMax - base > 0.3) {
      b.fundacoes.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(cx, base, cz),
          this.tmpQ.setFromAxisAngle(this.up, yaw).clone(),
          new THREE.Vector3(larg - 0.1, gMax - base, prof - 0.1),
        ),
      );
    }
    this.predios++;
    return true;
  }

  /** Árvore do kit (sempre visível). */
  addTree(id: ArvoreId, m: THREE.Matrix4, cor: THREE.Color): void {
    const e = new THREE.Vector3().setFromMatrixPosition(m);
    const [, b] = this.bloco(e.x, e.z);
    let lista = b.arvores.get(id);
    if (!lista) b.arvores.set(id, (lista = []));
    lista.push({ m, cores: { folha: cor } });
  }

  /** Registra a malha simples (de longe) de um bloco, para trocar com o modelo detalhado. */
  registerFar(chunkX: number, chunkZ: number, obj: THREE.Object3D): void {
    const b = this.blocos.get(`${chunkX}|${chunkZ}`);
    if (b) b.longe.push(obj);
    else obj.visible = true;
  }

  /** Monta as malhas instanciadas de todos os blocos. */
  build(): THREE.Group {
    for (const b of this.blocos.values()) {
      const perto = new THREE.Group();
      perto.name = `kit_predios_${b.i}_${b.j}`;
      for (const [id, inst] of b.predios) for (const parte of this.modelos.get(id)!) perto.add(this.instanced(parte, inst, true));
      if (b.fundacoes.length) {
        const im = new THREE.InstancedMesh(this.fundacaoGeo, this.fundacaoMat, b.fundacoes.length);
        b.fundacoes.forEach((m, k) => im.setMatrixAt(k, m));
        im.receiveShadow = true;
        im.computeBoundingSphere();
        perto.add(im);
      }
      b.perto = perto;
      this.group.add(perto);
      for (const [id, inst] of b.arvores)
        for (const parte of this.modelos.get(id)!) this.group.add(this.instanced(parte, inst, true));
    }
    return this.group;
  }

  private instanced(parte: Parte, inst: Instancia[], sombra: boolean): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(parte.geo, parte.mat, inst.length);
    inst.forEach((it, k) => {
      im.setMatrixAt(k, it.m);
      if (parte.tinta) im.setColorAt(k, it.cores[parte.tinta] ?? BRANCO);
    });
    im.castShadow = sombra;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  }

  /** Chamar a cada quadro: liga o detalhe nos blocos perto da câmera. */
  update(cam: THREE.Vector3): void {
    for (const b of this.blocos.values()) {
      const x0 = b.i * KIT_CHUNK, z0 = b.j * KIT_CHUNK;
      const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + KIT_CHUNK));
      const dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + KIT_CHUNK));
      const perto = dx * dx + dz * dz < DIST_DETALHE * DIST_DETALHE;
      if (b.perto) b.perto.visible = perto;
      for (const o of b.longe) o.visible = !perto;
    }
  }
}

const BRANCO = new THREE.Color(1, 1, 1);

/** Separa um modelo em partes (uma por material), já com a transformação aplicada. */
function extrairPartes(scene: THREE.Object3D): Parte[] {
  const partes: Parte[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    let tinta: Tinta | null = null;
    // Parede, telhado e toldo ficam brancos no material e recebem a cor de cada prédio
    if (mat.name === 'Parede') tinta = 'parede';
    else if (mat.name === 'Telhado') tinta = 'telhado';
    else if (mat.name === 'Toldo') tinta = 'toldo';
    else if (mat.name.startsWith('Folha')) tinta = 'folha';
    if (tinta && tinta !== 'folha') mat.color.set(0xffffff);
    partes.push({ geo, mat, tinta });
  });
  return partes;
}
