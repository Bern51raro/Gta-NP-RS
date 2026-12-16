import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLTF } from '../core/assets';
import type { VehicleSpec } from './specs';

/**
 * Modelo de carro pronto para animar sem física de rodas (trânsito):
 * cor da lataria trocada e cada roda num pivô próprio para girar.
 */
export interface CarModel {
  object: THREE.Group;
  /** Pivôs das rodas (girar em X). Dianteiras primeiro. */
  rodas: THREE.Group[];
  /** Pivôs de esterço das rodas dianteiras (girar em Y). */
  esterco: THREE.Group[];
}

export function paintBody(model: THREE.Object3D, spec: VehicleSpec, color: THREE.ColorRepresentation): void {
  if (!spec.materialLataria) return;
  const cache = new Map<THREE.Material, THREE.Material>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material) => {
      if (m.name !== spec.materialLataria) return m;
      let c = cache.get(m);
      if (!c) {
        c = (m as THREE.MeshStandardMaterial).clone();
        (c as THREE.MeshStandardMaterial).color.set(color);
        cache.set(m, c);
      }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

const bakedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });

/**
 * Junta todas as malhas de `root` numa malha só, com a cor de cada material
 * gravada nos vértices. Um carro do trânsito passa de ~16 para 5 chamadas
 * de desenho (carroceria + 4 rodas).
 */
function bake(root: THREE.Object3D, relativeTo: THREE.Object3D): THREE.Mesh | null {
  relativeTo.updateMatrixWorld(true);
  const inv = relativeTo.matrixWorld.clone().invert();
  const geos: THREE.BufferGeometry[] = [];
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const groups = src.groups.length ? src.groups : [{ start: 0, count: src.attributes.position.count, materialIndex: 0 }];
    const n = src.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (const gr of groups) {
      const m = mats[gr.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      const c = m.color ?? new THREE.Color(1, 1, 1);
      // vidro e plástico escuros continuam escuros; luzes ficam claras
      const e = m.emissive && m.emissiveIntensity > 0 ? m.emissive : null;
      const r = e ? Math.max(c.r, e.r) : c.r, g = e ? Math.max(c.g, e.g) : c.g, b = e ? Math.max(c.b, e.b) : c.b;
      for (let i = gr.start; i < Math.min(n, gr.start + gr.count); i++) colors.set([r, g, b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position);
    if (src.attributes.normal) g.setAttribute('normal', src.attributes.normal);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
    if (!g.attributes.normal) g.computeVertexNormals();
    geos.push(g);
    mesh.removeFromParent();
  }
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  if (!merged) return null;
  const out = new THREE.Mesh(merged, bakedMaterial);
  out.castShadow = out.receiveShadow = true;
  relativeTo.add(out);
  return out;
}

export async function loadCarModel(spec: VehicleSpec, color: THREE.ColorRepresentation, simplificar = true): Promise<CarModel> {
  const gltf = await loadGLTF(spec.modelo);
  const model = gltf.scene.clone(true);
  paintBody(model, spec, color);
  const object = new THREE.Group();
  const body = new THREE.Group();
  body.add(model);
  if (spec.modeloOlhaParaMenosZ) model.rotation.y = Math.PI;
  object.add(body);
  model.updateMatrixWorld(true);
  const rodas: THREE.Group[] = [];
  const esterco: THREE.Group[] = [];
  const q = new THREE.Quaternion();
  for (const key of ['fl', 'fr', 'rl', 'rr'] as const) {
    const node = model.getObjectByName(spec.rodas[key]);
    if (!node) continue;
    const steer = new THREE.Group();
    const spin = new THREE.Group();
    node.getWorldPosition(steer.position);
    node.getWorldQuaternion(q);
    node.removeFromParent();
    node.position.set(0, 0, 0);
    node.quaternion.copy(q);
    spin.add(node);
    steer.add(spin);
    object.add(steer);
    rodas.push(spin);
    if (key[0] === 'f') esterco.push(steer);
  }
  if (simplificar) {
    bake(body, body);
    for (const r of rodas) {
      const node = r.children[0];
      bake(node, r);
      node.removeFromParent();
    }
  }
  object.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  return { object, rodas, esterco };
}
