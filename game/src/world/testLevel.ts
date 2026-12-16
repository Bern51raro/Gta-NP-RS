import * as THREE from 'three';
import type { Physics } from '../physics/physics';

/**
 * Cenário de teste da fase 0: chão quadriculado, caixas, rampa e escada.
 * Serve para ajustar o controle do personagem antes do mapa real chegar.
 */
export function buildTestLevel(scene: THREE.Scene, physics: Physics): void {
  const { rapier: R, world } = physics;

  // Chão
  const size = 400;
  const groundMat = new THREE.MeshStandardMaterial({ map: gridTexture(), roughness: 0.95 });
  groundMat.map!.repeat.set(size / 4, size / 4);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  world.createCollider(R.ColliderDesc.cuboid(size / 2, 0.1, size / 2).setTranslation(0, -0.1, 0));

  const addBox = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, rotY = 0, rotX = 0) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.set(rotX, rotY, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    const q = new THREE.Quaternion().setFromEuler(mesh.rotation);
    world.createCollider(
      R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
    );
  };

  // "Prédios" de teste, com tons de fachada da serra
  const facade = [0xe8dcc4, 0xc98f6b, 0xd9c9a3, 0xb7c4c9, 0xf0e6d2];
  let i = 0;
  for (let gx = -2; gx <= 2; gx++) {
    for (let gz = -2; gz <= 2; gz++) {
      if (Math.abs(gx) < 1 && Math.abs(gz) < 1) continue;
      const h = 6 + ((gx * 7 + gz * 13 + 40) % 5) * 3;
      addBox(gx * 40, h / 2, gz * 40, 16, h, 16, facade[i++ % facade.length]);
    }
  }

  // Rampa (ladeira de 15°) e escada
  addBox(12, 1.3, -6, 6, 0.4, 10, 0x8a8f96, 0, THREE.MathUtils.degToRad(15));
  for (let s = 0; s < 8; s++) addBox(-12, (s + 1) * 0.1, -4 + s * 0.4, 4, (s + 1) * 0.2, 0.4, 0x9aa0a6);
  // Caixas soltas
  addBox(4, 0.5, 8, 1, 1, 1, 0xb5651d);
  addBox(5.2, 0.5, 8.3, 1, 1, 1, 0xb5651d, 0.4);
  addBox(4.6, 1.5, 8.1, 1, 1, 1, 0xb5651d, 0.2);
}

function gridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6f7a63';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 4;
  g.strokeRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.08)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(128, 0);
  g.lineTo(128, 256);
  g.moveTo(0, 128);
  g.lineTo(256, 128);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
