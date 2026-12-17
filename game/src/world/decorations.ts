import * as THREE from 'three';
import type { Physics } from '../physics/physics';
import { loadGLTF } from '../core/assets';
import type { CityData, Rua } from './cityData';
import type { HeightGrid } from './heightGrid';

const BASE = 'models/decoracao/';

/** Onde fica cada cópia de um modelo. */
interface Copia {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * Junta as malhas do modelo (já na posição dentro dele) e cria um
 * InstancedMesh por material: centenas de postes custam poucas chamadas de desenho.
 */
async function instanciar(arquivo: string, copias: Copia[], sombra: boolean): Promise<THREE.Group> {
  const g = new THREE.Group();
  if (!copias.length) return g;
  const gltf = await loadGLTF(BASE + arquivo);
  const raiz = gltf.scene;
  raiz.updateMatrixWorld(true);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const um = new THREE.Vector3(1, 1, 1);
  raiz.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const inst = new THREE.InstancedMesh(geo, mesh.material, copias.length);
    copias.forEach((c, i) => {
      q.setFromAxisAngle(up, c.yaw);
      inst.setMatrixAt(i, m.compose(new THREE.Vector3(c.x, c.y, c.z), q, um));
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = sombra;
    inst.receiveShadow = true;
    g.add(inst);
  });
  return g;
}

/** Ponto mais perto de uma rua (para não pôr poste no meio do cruzamento). */
function distRua(ruas: Rua[], x: number, z: number, ignorar: Rua): number {
  let best = Infinity;
  for (const r of ruas) {
    if (r === ignorar || r.pedestre) continue;
    const p = r.pontos;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.largura / 2;
      if (d < best) best = d;
    }
  }
  return best;
}

export interface DecoracaoStats {
  postes: number;
  bancos: number;
  canteiros: number;
  lixeiras: number;
  hidrantes: number;
  abrigos: number;
  portico: boolean;
}

/**
 * Decoração da cidade (polimento): postes e lixeiras nas calçadas do centro,
 * a Praça das Flores com coreto, canteiros de hortênsias e bancos, e o
 * pórtico de entrada sobre a rodovia.
 */
export async function placeDecorations(city: CityData, grid: HeightGrid, physics: Physics, group: THREE.Group): Promise<DecoracaoStats> {
  const R = physics.rapier;
  const fixo = (desc: InstanceType<typeof R.ColliderDesc>, x: number, y: number, z: number, yaw = 0) => {
    desc.setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    physics.world.createCollider(desc);
  };
  const praca = city.marcos.find((m) => m.nome === 'Praça das Flores') ?? { x: 0, z: 0, y: 0 };

  // ---------- postes e lixeiras nas calçadas do centro ----------
  const postes: Copia[] = [];
  const lixeiras: Copia[] = [];
  const hidrantes: Copia[] = [];
  const abrigos: Copia[] = [];
  const PRINCIPAIS = ['primary', 'secondary', 'tertiary'];
  const carros = city.ruas.filter((r) => !r.pedestre && !r.terra && r.calcada > 0 && r.largura >= 5);
  const RAIO = 650;
  const PASSO = 30;
  for (const r of carros) {
    const p = r.pontos;
    let falta = PASSO / 2;
    let lado = 1;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      let s = falta;
      while (s < len) {
        const x0 = ax + dx * s, z0 = az + dz * s;
        s += PASSO;
        lado = -lado;
        if (Math.hypot(x0 - praca.x, z0 - praca.z) > RAIO) continue;
        // na calçada, do lado da rua, virado para ela
        const off = r.largura / 2 + Math.min(r.calcada, 2.5) * 0.75;
        const x = x0 + -dz * off * lado, z = z0 + dx * off * lado;
        if (distRua(carros, x, z, r) < 1.2) continue; // cruzamento
        if (Math.hypot(x - praca.x, z - praca.z) < 26) continue;
        const y = grid.sample(x, z) + 0.12;
        postes.push({ x, y, z, yaw: Math.atan2(dx, dz) });
        if (postes.length % 4 === 0) lixeiras.push({ x: x + dx * 1.5, y, z: z + dz * 1.5, yaw: Math.atan2(dx, dz) });
        // hidrante de vez em quando, um pouco antes do poste
        if (postes.length % 5 === 2) {
          const hx = x - dx * 4, hz = z - dz * 4;
          if (distRua(carros, hx, hz, r) > 1.2) hidrantes.push({ x: hx, y: grid.sample(hx, hz) + 0.12, z: hz, yaw: Math.atan2(dx, dz) });
        }
        // ponto de ônibus nas ruas principais (de costas para os prédios, de frente para a rua)
        if (PRINCIPAIS.includes(r.tipo) && postes.length % 9 === 4 && r.calcada >= 1.8) {
          const off2 = r.largura / 2 + r.calcada + 0.3;
          const ax2 = x0 - dz * off2 * lado + dx * 6, az2 = z0 + dx * off2 * lado + dz * 6;
          const longe = abrigos.every((a) => Math.hypot(a.x - ax2, a.z - az2) > 180);
          if (longe && distRua(carros, ax2, az2, r) > 4)
            abrigos.push({ x: ax2, y: grid.sample(ax2, az2) + 0.05, z: az2, yaw: Math.atan2(dz * lado, -dx * lado) });
        }
      }
      falta = s - len;
    }
  }

  // ---------- Praça das Flores ----------
  const bancos: Copia[] = [];
  const canteiros: Copia[] = [];
  const py = (x: number, z: number) => grid.sample(x, z);
  const cy = py(praca.x, praca.z);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const ca = (x: number) => ({ x: praca.x + Math.sin(a) * x, z: praca.z + Math.cos(a) * x });
    // canteiro deitado ao longo do círculo
    const c = ca(15);
    canteiros.push({ ...c, y: py(c.x, c.z), yaw: a + Math.PI / 2 });
    // bancos entre os canteiros, olhando para o coreto
    const a2 = a + Math.PI / 8;
    const b = { x: praca.x + Math.sin(a2) * 11, z: praca.z + Math.cos(a2) * 11 };
    bancos.push({ ...b, y: py(b.x, b.z), yaw: a2 });
    const l = { x: praca.x + Math.sin(a2) * 20, z: praca.z + Math.cos(a2) * 20 };
    postes.push({ ...l, y: py(l.x, l.z), yaw: 0 });
    if (k % 2 === 0) lixeiras.push({ x: praca.x + Math.sin(a2) * 12.6, y: py(b.x, b.z), z: praca.z + Math.cos(a2) * 12.6, yaw: a2 });
  }
  // canteiros também ao longo dos caminhos de fora
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    for (const d of [27, 34]) {
      const c = { x: praca.x + Math.sin(a) * d, z: praca.z + Math.cos(a) * d };
      if (distRua(carros, c.x, c.z, carros[0]) < 3) continue;
      canteiros.push({ ...c, y: py(c.x, c.z), yaw: a });
    }
  }

  const [gPostes, gBancos, gCanteiros, gLixo, gHidr, gAbrigo] = await Promise.all([
    instanciar('poste.glb', postes, true),
    instanciar('banco_praca.glb', bancos, true),
    instanciar('canteiro.glb', canteiros, true),
    instanciar('lixeira.glb', lixeiras, false),
    instanciar('hidrante.glb', hidrantes, false),
    instanciar('abrigo_onibus.glb', abrigos, true),
  ]);
  group.add(gPostes, gBancos, gCanteiros, gLixo, gHidr, gAbrigo);
  for (const h of hidrantes) fixo(R.ColliderDesc.cylinder(0.4, 0.14), h.x, h.y + 0.4, h.z);
  for (const a of abrigos) {
    // fundo de vidro e teto (dá para sentar no banco por dentro)
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    fixo(R.ColliderDesc.cuboid(1.6, 1.2, 0.05), a.x - fx * 0.6, a.y + 1.2, a.z - fz * 0.6, a.yaw);
    fixo(R.ColliderDesc.cuboid(1.75, 0.05, 0.85), a.x + fx * 0.1, a.y + 2.45, a.z + fz * 0.1, a.yaw);
  }
  for (const p of postes) fixo(R.ColliderDesc.cylinder(2.2, 0.12), p.x, p.y + 2.2, p.z);
  for (const b of bancos) fixo(R.ColliderDesc.cuboid(0.85, 0.45, 0.25), b.x, b.y + 0.45, b.z, b.yaw);
  for (const c of canteiros) fixo(R.ColliderDesc.cuboid(2.1, 0.2, 0.9), c.x, c.y + 0.2, c.z, c.yaw);
  for (const l of lixeiras) fixo(R.ColliderDesc.cylinder(0.45, 0.24), l.x, l.y + 0.45, l.z);

  // coreto no centro, escada virada para o sul (lado da avenida)
  const coreto = (await loadGLTF(BASE + 'coreto.glb')).scene.clone(true);
  coreto.position.set(praca.x, cy - 0.15, praca.z);
  coreto.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = o.receiveShadow = true) : null));
  group.add(coreto);
  fixo(R.ColliderDesc.cylinder(0.4, 4.2), praca.x, cy + 0.25, praca.z);
  fixo(R.ColliderDesc.cylinder(0.12, 4.6), praca.x, cy + 4.1, praca.z);
  for (let k = 0; k < 8; k++) {
    const a = ((22.5 + k * 45) * Math.PI) / 180;
    fixo(R.ColliderDesc.cylinder(1.6, 0.13), praca.x + Math.sin(a) * 3.85, cy + 2.3, praca.z + Math.cos(a) * 3.85);
  }
  // degraus (rampa invisível) para subir no coreto pela frente
  fixo(R.ColliderDesc.cuboid(1.0, 0.05, 0.8), praca.x, cy + 0.25, praca.z + 4.9);
  fixo(R.ColliderDesc.cuboid(1.0, 0.05, 0.6), praca.x, cy + 0.5, praca.z + 4.5);

  // ---------- pórtico na rodovia ----------
  let portico = false;
  const rodovia = city.ruas.filter((r) => r.nome === 'Rodovia Presidente Getúlio Vargas');
  let melhor: { x: number; z: number; dx: number; dz: number; d: number; largura: number } | null = null;
  for (const r of rodovia) {
    const p = r.pontos;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x = p[i], z = p[i + 1];
      const d = Math.hypot(x - praca.x, z - praca.z);
      if (d > 1150 || (melhor && d < melhor.d)) continue;
      const l = Math.hypot(p[i + 2] - x, p[i + 3] - z);
      if (l < 4) continue;
      melhor = { x, z, dx: (p[i + 2] - x) / l, dz: (p[i + 3] - z) / l, d, largura: r.largura };
    }
  }
  if (melhor) {
    const m = melhor;
    const yaw = Math.atan2(m.dx, m.dz);
    const y = Math.min(grid.sample(m.x, m.z), grid.sample(m.x - m.dz * 8.8, m.z + m.dx * 8.8), grid.sample(m.x + m.dz * 8.8, m.z - m.dx * 8.8));
    const obj = (await loadGLTF(BASE + 'portico.glb')).scene.clone(true);
    obj.position.set(m.x, y - 0.3, m.z);
    obj.rotation.y = yaw;
    obj.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = o.receiveShadow = true) : null));
    obj.name = 'Pórtico';
    group.add(obj);
    for (const s of [-1, 1]) {
      // torres em x = ±8,8 no modelo (eixo local X = lado da rua)
      const tx = m.x + Math.cos(yaw) * 8.8 * s, tz = m.z - Math.sin(yaw) * 8.8 * s;
      fixo(R.ColliderDesc.cuboid(1.95, 6, 1.95), tx, y + 5.7, tz, yaw);
    }
    portico = true;
  }
  return { postes: postes.length, bancos: bancos.length, canteiros: canteiros.length, lixeiras: lixeiras.length, hidrantes: hidrantes.length, abrigos: abrigos.length, portico };
}
