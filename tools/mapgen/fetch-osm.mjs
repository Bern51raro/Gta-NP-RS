#!/usr/bin/env node
// Baixa do OpenStreetMap (Overpass API) tudo que o gerador do mapa precisa
// dentro da área definida em game/src/world/mapArea.json e salva em data/osm/.
// Uso: node tools/mapgen/fetch-osm.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const area = JSON.parse(await readFile(join(root, 'game/src/world/mapArea.json'), 'utf8'));
const { sul, oeste, norte, leste } = area.limites;
const bbox = `${sul},${oeste},${norte},${leste}`;

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

// Ruas, prédios, áreas (praças, parques, água) e pontos de interesse.
const query = `
[out:json][timeout:180];
(
  way["highway"](${bbox});
  way["building"](${bbox});
  relation["building"](${bbox});
  way["building:part"](${bbox});
  way["landuse"](${bbox});
  way["leisure"](${bbox});
  way["natural"](${bbox});
  way["waterway"](${bbox});
  way["amenity"](${bbox});
  way["shop"](${bbox});
  way["tourism"](${bbox});
  node["amenity"](${bbox});
  node["shop"](${bbox});
  node["tourism"](${bbox});
  node["highway"~"traffic_signals|stop|crossing"](${bbox});
  way["barrier"](${bbox});
);
(._;>;);
out body;
`;

async function fetchOverpass() {
  let lastErr;
  for (const url of ENDPOINTS) {
    try {
      console.log(`Baixando de ${url} …`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'gta-np-mapgen/0.1' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn(`  falhou: ${err.message}`);
      lastErr = err;
    }
  }
  throw lastErr;
}

const data = await fetchOverpass();
await mkdir(join(root, 'data/osm'), { recursive: true });
const out = join(root, 'data/osm/area.json');
await writeFile(out, JSON.stringify(data));

// Resumo para conferir a cobertura do OSM na cidade
const els = data.elements;
const ways = els.filter((e) => e.type === 'way');
const pois = els.filter((e) => e.tags && (e.tags.amenity || e.tags.shop || e.tags.tourism));
const count = (pred) => els.filter((e) => e.tags && pred(e.tags)).length;
console.log(`\nSalvo em ${out}`);
console.log(`Elementos: ${els.length} (vias e áreas: ${ways.length})`);
console.log(`Ruas: ${ways.filter((w) => w.tags?.highway).length}`);
console.log(`Prédios: ${count((t) => t.building)}`);
console.log(`Prédios com altura ou andares: ${count((t) => t.building && (t.height || t['building:levels']))}`);
console.log(`Bancos: ${count((t) => t.amenity === 'bank')}`);
console.log(`Postos: ${count((t) => t.amenity === 'fuel')}`);
console.log(`Lojas: ${count((t) => t.shop)}`);
console.log('\nPontos de interesse com nome:');
for (const p of pois.filter((p) => p.tags.name).slice(0, 80)) {
  console.log(`  ${p.tags.amenity || p.tags.shop || p.tags.tourism}: ${p.tags.name}`);
}
