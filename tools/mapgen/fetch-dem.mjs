#!/usr/bin/env node
// Baixa o relevo Copernicus GLO-30 (30 m, licença livre da ESA) e recorta a
// área do mapa com 300 m de folga. Salva em data/dem/relevo.json.
// Uso: node tools/mapgen/fetch-dem.mjs [caminho-local-do-tif]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromArrayBuffer } from 'geotiff';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const area = JSON.parse(await readFile(join(root, 'game/src/world/mapArea.json'), 'utf8'));
const MARGIN_DEG = 0.003; // ~300 m
const b = {
  sul: area.limites.sul - MARGIN_DEG,
  norte: area.limites.norte + MARGIN_DEG,
  oeste: area.limites.oeste - MARGIN_DEG,
  leste: area.limites.leste + MARGIN_DEG,
};

// Tile de 1°x1° que contém a área (sul/oeste do canto)
const latTile = Math.floor(b.sul);
const lonTile = Math.floor(b.oeste);
const ns = latTile < 0 ? `S${String(-latTile).padStart(2, '0')}` : `N${String(latTile).padStart(2, '0')}`;
const ew = lonTile < 0 ? `W${String(-lonTile).padStart(3, '0')}` : `E${String(lonTile).padStart(3, '0')}`;
const name = `Copernicus_DSM_COG_10_${ns}_00_${ew}_00_DEM`;
const url = `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`;

let buf;
if (process.argv[2]) {
  buf = (await readFile(process.argv[2])).buffer;
} else {
  console.log(`Baixando ${url} …`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  buf = await res.arrayBuffer();
}

const tiff = await fromArrayBuffer(buf);
const img = await tiff.getImage();
const [ox, oy] = img.getOrigin();
const [rx, ry] = img.getResolution(); // ry é negativo
const W = img.getWidth();
const H = img.getHeight();
const x0 = Math.max(0, Math.floor((b.oeste - ox) / rx));
const x1 = Math.min(W, Math.ceil((b.leste - ox) / rx) + 1);
const y0 = Math.max(0, Math.floor((b.norte - oy) / ry));
const y1 = Math.min(H, Math.ceil((b.sul - oy) / ry) + 1);
const [raster] = await img.readRasters({ window: [x0, y0, x1, y1] });

const out = {
  fonte: 'Copernicus DEM GLO-30 (ESA), modelo de superfície; contém copas de árvores e prédios',
  // Coordenada do centro do primeiro pixel (canto noroeste) e passo em graus
  lon0: ox + (x0 + 0.5) * rx,
  lat0: oy + (y0 + 0.5) * ry,
  dLon: rx,
  dLat: ry,
  largura: x1 - x0,
  altura: y1 - y0,
  // Alturas em metros, linha por linha de norte para sul, com 1 casa decimal
  alturas: Array.from(raster, (v) => Math.round(v * 10) / 10),
};
await mkdir(join(root, 'data/dem'), { recursive: true });
await writeFile(join(root, 'data/dem/relevo.json'), JSON.stringify(out));
const min = Math.min(...out.alturas);
const max = Math.max(...out.alturas);
console.log(`Relevo ${out.largura}x${out.altura} pontos, de ${min} m a ${max} m de altitude.`);
