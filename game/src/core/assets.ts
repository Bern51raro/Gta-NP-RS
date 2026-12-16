import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

/** Carrega cada GLB uma vez só; quem pede de novo recebe o mesmo resultado. */
const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const cache = new Map<string, Promise<GLTF>>();

export function loadGLTF(path: string): Promise<GLTF> {
  let p = cache.get(path);
  if (!p) {
    // Caminho relativo à pasta public/, respeitando o "base" do Vite
    p = loader.loadAsync(import.meta.env.BASE_URL + path);
    cache.set(path, p);
  }
  return p;
}
