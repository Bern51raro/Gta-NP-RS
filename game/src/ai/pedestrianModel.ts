import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLTF } from '../core/assets';

export const PEDESTRE_MODELO = 'models/characters/pedestre.glb';
export const POLICIAL_MODELO = 'models/characters/policial.glb';

/** Partes do corpo, na ordem das cores (tools/blender/np_pedestre.py). */
const PARTES = ['Pele', 'Camisa', 'Calca', 'Sapato', 'Cabelo', 'Quepe', 'Cinto', 'Distintivo'] as const;

const PALETA = {
  pele: [0xf1c9a5, 0xe0ac8a, 0xd29b78, 0xb57b55, 0x8d5a3b, 0x5c3a24],
  camisa: [0x3f6fa8, 0xb03a3a, 0xe8e4da, 0x2f6b4f, 0xd9a83a, 0x6b4c8a, 0x2b2b2b, 0xd46f2e, 0x87a8c8, 0xc45b84, 0x7a8a5a],
  calca: [0x2d3442, 0x1f2a44, 0x4a4a4a, 0x6b5a45, 0x22313f, 0x8a8f99, 0x3b3226],
  sapato: [0x2a211c, 0x111111, 0xe6e6e6, 0x5a3a22, 0x3a4a6a],
  cabelo: [0x1c1410, 0x3a2a1e, 0x6b4a2b, 0xb89060, 0x8c8c8c, 0x111111, 0x7a3b1c],
};

const templates = new Map<string, { scene: THREE.Object3D; clips: THREE.AnimationClip[] }>();

/** Farda: camisa, calça, sapato, quepe, cinto e distintivo fixos. */
export const FARDA = { camisa: 0x2f4a78, calca: 0x1f2a40, sapato: 0x141414, quepe: 0x1d2a44, cinto: 0x151515, distintivo: 0xd8b040 };

/**
 * Junta as 5 partes (um material cada) numa malha só, com um atributo
 * "parte" por vértice. Assim cada pedestre é uma chamada de desenho e
 * as cores mudam por pedestre num shader pequeno.
 */
function mergeParts(scene: THREE.Object3D): void {
  const skinned: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
  });
  if (!skinned.length) throw new Error('Pedestre sem malha com esqueleto');
  const geos = skinned.map((m) => {
    const g = m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) g.deleteAttribute(name);
    const nome = (Array.isArray(m.material) ? m.material[0] : m.material).name;
    const idx = Math.max(0, PARTES.indexOf(nome as (typeof PARTES)[number]));
    g.setAttribute('parte', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(idx), 1));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  if (!merged) throw new Error('Não deu para juntar as partes do pedestre');
  const first = skinned[0];
  const mesh = new THREE.SkinnedMesh(merged, new THREE.MeshStandardMaterial());
  mesh.name = 'corpo';
  mesh.position.copy(first.position);
  mesh.quaternion.copy(first.quaternion);
  mesh.scale.copy(first.scale);
  first.parent!.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  for (const m of skinned) m.removeFromParent();
}

export async function loadPedestrianTemplate(path = PEDESTRE_MODELO): Promise<void> {
  if (templates.has(path)) return;
  const gltf = await loadGLTF(path);
  // SkeletonUtils.clone mantém o esqueleto ligado aos ossos da cópia
  const scene = cloneSkinned(gltf.scene);
  mergeParts(scene);
  templates.set(path, { scene, clips: gltf.animations });
}

function pick<T>(list: readonly T[], r: number): T {
  return list[Math.floor(r * list.length) % list.length];
}

/** Material com cor por parte do corpo (pele, camisa, calça, sapato, cabelo). */
export function pedestrianMaterial(rnd: () => number, policial = false): THREE.MeshStandardMaterial {
  const f = FARDA;
  const hex = policial
    ? [pick(PALETA.pele, rnd()), f.camisa, f.calca, f.sapato, pick(PALETA.cabelo, rnd()), f.quepe, f.cinto, f.distintivo]
    : [pick(PALETA.pele, rnd()), pick(PALETA.camisa, rnd()), pick(PALETA.calca, rnd()), pick(PALETA.sapato, rnd()), pick(PALETA.cabelo, rnd()), 0, 0, 0];
  const cores = hex.map((h) => new THREE.Color(h));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.coresParte = { value: cores };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float parte;\nvarying float vParte;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvParte = parte;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 coresParte[8];\nvarying float vParte;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          int i = int(vParte + 0.5);
          vec3 c = coresParte[0];
          if (i == 1) c = coresParte[1];
          else if (i == 2) c = coresParte[2];
          else if (i == 3) c = coresParte[3];
          else if (i == 4) c = coresParte[4];
          else if (i == 5) c = coresParte[5];
          else if (i == 6) c = coresParte[6];
          else if (i == 7) c = coresParte[7];
          diffuseColor.rgb *= c;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'pedestre-partes';
  return mat;
}

export type PedClip = 'Idle' | 'Walk' | 'Run' | 'Aim' | 'Rendido';

export interface PedestrianModel {
  object: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Record<PedClip, THREE.AnimationAction>;
  material: THREE.MeshStandardMaterial;
}

/** Um pedestre novo, com roupa sorteada. Chamar loadPedestrianTemplate antes. */
export function createPedestrianModel(rnd: () => number, path = PEDESTRE_MODELO): PedestrianModel {
  const template = templates.get(path);
  if (!template) throw new Error(`loadPedestrianTemplate(${path}) não foi chamado`);
  const root = cloneSkinned(template.scene);
  const material = pedestrianMaterial(rnd, path === POLICIAL_MODELO);
  // altura e corpo variam um pouco
  const s = 0.92 + rnd() * 0.14;
  root.scale.set(s * (0.95 + rnd() * 0.1), s, s);
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) {
      m.material = material;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
    }
  });
  const object = new THREE.Group().add(root);
  const mixer = new THREE.AnimationMixer(root);
  const get = (n: PedClip) => {
    const clip = THREE.AnimationClip.findByName(template.clips, n);
    if (!clip) throw new Error(`Animação ${n} não encontrada no pedestre`);
    const a = mixer.clipAction(clip);
    a.play();
    a.time = rnd() * clip.duration;
    return a;
  };
  const actions = { Idle: get('Idle'), Walk: get('Walk'), Run: get('Run'), Aim: get('Aim'), Rendido: get('Rendido') };
  actions.Aim.setEffectiveWeight(0);
  actions.Rendido.setEffectiveWeight(0);
  return { object, mixer, actions, material };
}
