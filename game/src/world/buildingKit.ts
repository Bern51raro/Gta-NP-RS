import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLTF } from '../core/assets';
import type { CityData, Predio } from './cityData';

/**
 * Kit de prédios genéricos e árvores feito no Blender (tools/blender/gerar_kit.py).
 * Os prédios retangulares do mapa ganham um modelo do kit, esticado para caber
 * na pegada. Cada modelo tem duas versões: completa (perto) e leve (_lod, média distância,
 * uma chamada de desenho por modelo). Longe fica a caixa simples do cityBuilder.
 * As árvores do kit aparecem em qualquer distância.
 *
 * Convenção dos modelos: metros, origem no centro da base, frente para +Z, largura em X.
 */
const PASTA = 'models/cidade/';
/** Igual ao CHUNK do cityBuilder: cada bloco troca de detalhe junto com as caixas simples. */
export const KIT_CHUNK = 384;
/** Blocos a menos disso (m) da câmera mostram os modelos do kit; os outros, as caixas simples. */
const DIST_DETALHE = 320;
/** Até esta distância (m) o modelo aparece completo; depois, na versão leve. */
const DIST_COMPLETO = 110;
/** A câmera precisa andar isso (m) para as listas serem refeitas. */
const PASSO_UPDATE = 6;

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
interface Bloco {
  i: number;
  j: number;
  /** o bloco está perto da câmera (modelos ligados, caixas simples desligadas) */
  perto: boolean;
  longe: THREE.Object3D[];
}
interface Instancia {
  m: THREE.Matrix4;
  x: number;
  z: number;
  /** prédios pertencem a um bloco; árvores não (aparecem sempre) */
  bloco: Bloco | null;
  parede: THREE.Color;
  telhado: THREE.Color;
  toldo: THREE.Color;
  fundacao: THREE.Matrix4 | null;
}
/** Versão completa: uma malha instanciada por material, todas com a mesma lista de posições. */
interface Completo {
  malhas: THREE.InstancedMesh[];
  matriz: THREE.InstancedBufferAttribute;
  cores: Record<'parede' | 'telhado' | 'toldo', THREE.InstancedBufferAttribute>;
}
/** Versão leve: tudo numa malha só, com as cores por vértice (1 chamada de desenho por modelo). */
interface Leve {
  malha: THREE.InstancedMesh;
  cores: Record<'parede' | 'telhado' | 'toldo', THREE.InstancedBufferAttribute>;
}
interface Modelo {
  inst: Instancia[];
  completo?: Completo;
  leve?: Leve;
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
  private partes = new Map<string, { completo: Parte[]; leve: THREE.BufferGeometry }>();
  private modelos = new Map<string, Modelo>();
  private blocos = new Map<string, Bloco>();
  private ruas: IndiceRuas | null = null;
  private fundacoes!: THREE.InstancedMesh;
  private ultimo = new THREE.Vector3(Infinity, 0, 0);
  private tmpQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  /** quantos prédios ganharam modelo */
  predios = 0;

  /** Carrega os modelos do kit. Se algum faltar, devolve null e a cidade fica com as caixas simples. */
  static async load(): Promise<CityKit | null> {
    const ids = [...Object.keys(PREDIOS), ...ARVORES];
    try {
      const gltfs = await Promise.all(ids.flatMap((id) => [loadGLTF(`${PASTA}${id}.glb`), loadGLTF(`${PASTA}${id}_lod.glb`)]));
      const kit = new CityKit();
      ids.forEach((id, i) => kit.partes.set(id, { completo: extrairPartes(gltfs[i * 2].scene), leve: juntarLeve(gltfs[i * 2 + 1].scene) }));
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

  private bloco(x: number, z: number): Bloco {
    const i = Math.floor(x / KIT_CHUNK), j = Math.floor(z / KIT_CHUNK);
    const key = `${i}|${j}`;
    let b = this.blocos.get(key);
    if (!b) this.blocos.set(key, (b = { i, j, perto: true, longe: [] }));
    return b;
  }

  private modelo(id: string): Modelo {
    let m = this.modelos.get(id);
    if (!m) this.modelos.set(id, (m = { inst: [] }));
    return m;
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
    const q = this.tmpQ.setFromAxisAngle(this.up, yaw);

    this.modelo(id).inst.push({
      m: new THREE.Matrix4().compose(new THREE.Vector3(cx, gMax - 0.05, cz), q, new THREE.Vector3(sx, sy, sz)),
      x: cx,
      z: cz,
      // mesmo bloco que o cityBuilder usa para a caixa simples (primeiro canto do contorno)
      bloco: this.bloco(c[0], c[1]),
      parede,
      telhado,
      toldo: new THREE.Color(TOLDOS[seed % TOLDOS.length]),
      // Fundação: cobre o desnível do terreno embaixo do modelo
      fundacao: gMax - base > 0.3 ? new THREE.Matrix4().compose(new THREE.Vector3(cx, base, cz), q, new THREE.Vector3(larg - 0.1, gMax - base, prof - 0.1)) : null,
    });
    this.predios++;
    return true;
  }

  /** Árvore do kit (sempre visível; completa de perto e leve de longe). */
  addTree(id: ArvoreId, m: THREE.Matrix4, cor: THREE.Color): void {
    const e = new THREE.Vector3().setFromMatrixPosition(m);
    this.modelo(id).inst.push({ m, x: e.x, z: e.z, bloco: null, parede: cor, telhado: BRANCO, toldo: BRANCO, fundacao: null });
  }

  /** Registra a malha simples (de longe) de um bloco, para trocar com os modelos. */
  registerFar(chunkX: number, chunkZ: number, obj: THREE.Object3D): void {
    this.blocos.get(`${chunkX}|${chunkZ}`)?.longe.push(obj);
  }

  /** Cria as malhas instanciadas. As posições são preenchidas a cada update(). */
  build(): THREE.Group {
    let nFund = 0;
    for (const [id, mod] of this.modelos) {
      const n = mod.inst.length;
      nFund += mod.inst.filter((i) => i.fundacao).length;
      const partes = this.partes.get(id)!;
      // completa: as partes dividem matriz e cores
      const matriz = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage);
      const cores = novasCores(n);
      const malhas = partes.completo.map((parte) => {
        const im = new THREE.InstancedMesh(parte.geo, parte.mat, n);
        im.instanceMatrix = matriz;
        const tinta = parte.tinta === 'folha' ? 'parede' : parte.tinta;
        if (tinta) im.instanceColor = cores[tinta];
        im.castShadow = true;
        im.receiveShadow = true;
        im.frustumCulled = false;
        im.count = 0;
        this.group.add(im);
        return im;
      });
      mod.completo = { malhas, matriz, cores };
      // leve: uma malha só; sombra só na completa (a área de sombra fica perto do jogador)
      const geo = partes.leve.clone();
      const coresLeve = novasCores(n);
      geo.setAttribute('iParede', coresLeve.parede);
      geo.setAttribute('iTelhado', coresLeve.telhado);
      geo.setAttribute('iToldo', coresLeve.toldo);
      const malha = new THREE.InstancedMesh(geo, MATERIAL_LEVE, n);
      malha.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      malha.receiveShadow = true;
      malha.frustumCulled = false;
      malha.count = 0;
      this.group.add(malha);
      mod.leve = { malha, cores: coresLeve };
    }
    this.fundacoes = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      new THREE.MeshStandardMaterial({ color: 0x6b6862, roughness: 0.95 }),
      Math.max(1, nFund),
    );
    this.fundacoes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fundacoes.receiveShadow = true;
    this.fundacoes.frustumCulled = false;
    this.fundacoes.count = 0;
    this.group.add(this.fundacoes);
    return this.group;
  }

  /** Chamar a cada quadro. Só refaz as listas quando a câmera anda alguns metros. */
  update(cam: THREE.Vector3): void {
    if (!this.fundacoes || (cam.x - this.ultimo.x) ** 2 + (cam.z - this.ultimo.z) ** 2 < PASSO_UPDATE ** 2) return;
    this.ultimo.copy(cam);

    for (const b of this.blocos.values()) {
      const x0 = b.i * KIT_CHUNK, z0 = b.j * KIT_CHUNK;
      const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + KIT_CHUNK));
      const dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + KIT_CHUNK));
      b.perto = dx * dx + dz * dz < DIST_DETALHE * DIST_DETALHE;
      for (const o of b.longe) o.visible = !b.perto;
    }

    let nf = 0;
    const perto2 = DIST_COMPLETO * DIST_COMPLETO;
    for (const mod of this.modelos.values()) {
      const c = mod.completo!, l = mod.leve!;
      let nc = 0, nl = 0;
      for (const it of mod.inst) {
        if (it.bloco && !it.bloco.perto) continue;
        if ((it.x - cam.x) ** 2 + (it.z - cam.z) ** 2 < perto2) {
          it.m.toArray(c.matriz.array, nc * 16);
          escreverCores(c.cores, nc++, it);
        } else {
          l.malha.setMatrixAt(nl, it.m);
          escreverCores(l.cores, nl++, it);
        }
        if (it.fundacao) this.fundacoes.setMatrixAt(nf++, it.fundacao);
      }
      for (const im of c.malhas) im.count = nc;
      l.malha.count = nl;
      c.matriz.needsUpdate = true;
      l.malha.instanceMatrix.needsUpdate = true;
      for (const a of [...Object.values(c.cores), ...Object.values(l.cores)]) a.needsUpdate = true;
    }
    this.fundacoes.count = nf;
    this.fundacoes.instanceMatrix.needsUpdate = true;
  }
}

function novasCores(n: number): Record<'parede' | 'telhado' | 'toldo', THREE.InstancedBufferAttribute> {
  const f = () => new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  return { parede: f(), telhado: f(), toldo: f() };
}

function escreverCores(cores: Record<'parede' | 'telhado' | 'toldo', THREE.InstancedBufferAttribute>, k: number, it: Instancia) {
  cores.parede.setXYZ(k, it.parede.r, it.parede.g, it.parede.b);
  cores.telhado.setXYZ(k, it.telhado.r, it.telhado.g, it.telhado.b);
  cores.toldo.setXYZ(k, it.toldo.r, it.toldo.g, it.toldo.b);
}

const BRANCO = new THREE.Color(1, 1, 1);

function tintaDe(nome: string): Tinta | null {
  if (nome === 'Parede') return 'parede';
  if (nome === 'Telhado') return 'telhado';
  if (nome === 'Toldo') return 'toldo';
  if (nome.startsWith('Folha')) return 'folha';
  return null;
}
/** Código da tinta na versão leve: 0 nenhuma, 1 parede/folha, 2 telhado, 3 toldo. */
const CODIGO: Record<Tinta, number> = { parede: 1, folha: 1, telhado: 2, toldo: 3 };

/** Junta a versão leve numa geometria só, com a cor de cada material nos vértices. */
function juntarLeve(scene: THREE.Object3D): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const src = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.getAttribute('position'));
    g.setAttribute('normal', src.getAttribute('normal'));
    if (src.index) g.setIndex(src.index);
    const n = g.getAttribute('position').count;
    const tinta = tintaDe(mat.name);
    // parede, telhado e toldo ficam brancos: a cor vem de cada prédio
    const cor = tinta && tinta !== 'folha' ? BRANCO : mat.color;
    const col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) col.set([cor.r, cor.g, cor.b], k * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aTinta', new THREE.BufferAttribute(new Float32Array(n).fill(tinta ? CODIGO[tinta] : 0), 1));
    geos.push(g);
  });
  const g = mergeGeometries(geos);
  if (!g) throw new Error('Versão leve vazia');
  g.computeBoundingSphere();
  return g;
}

/** Material da versão leve: cor por vértice vezes a cor do prédio escolhida por aTinta. */
const MATERIAL_LEVE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
MATERIAL_LEVE.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute float aTinta;\nattribute vec3 iParede;\nattribute vec3 iTelhado;\nattribute vec3 iToldo;',
    )
    .replace(
      '#include <color_vertex>',
      '#include <color_vertex>\nvColor.xyz *= aTinta < 0.5 ? vec3(1.0) : aTinta < 1.5 ? iParede : aTinta < 2.5 ? iTelhado : iToldo;',
    );
};

/** Separa um modelo em partes (uma por material), já com a transformação aplicada. */
function extrairPartes(scene: THREE.Object3D): Parte[] {
  const partes: Parte[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    // Parede, telhado e toldo ficam brancos no material e recebem a cor de cada prédio
    const tinta = tintaDe(mat.name);
    if (tinta && tinta !== 'folha') mat.color.set(0xffffff);
    partes.push({ geo, mat, tinta });
  });
  return partes;
}
