import * as THREE from 'three';

/**
 * Texturas feitas por código, para a cidade não depender de arquivos ainda.
 * Quando chegarem as texturas de verdade (fotos de fachada, asfalto PBR),
 * basta trocar a função correspondente por um TextureLoader.
 */

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ruído determinístico (não muda a cada recarga). */
function noise(g: CanvasRenderingContext2D, s: number, base: [number, number, number], amp: number, seed: number, dots = 6000) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  g.fillStyle = `rgb(${base.join(',')})`;
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < dots; i++) {
    const v = (rnd() - 0.5) * amp;
    g.fillStyle = `rgba(${base.map((c) => Math.max(0, Math.min(255, c + v))).join(',')},0.6)`;
    const r = 1 + rnd() * 2;
    g.fillRect(rnd() * s, rnd() * s, r, r);
  }
}

export const makeAsphalt = () => canvas(256, (g, s) => noise(g, s, [72, 72, 74], 40, 7, 9000));
export const makeSidewalk = () =>
  canvas(256, (g, s) => {
    noise(g, s, [178, 172, 162], 30, 11);
    g.strokeStyle = 'rgba(90,85,80,0.5)';
    g.lineWidth = 2;
    for (let k = 0; k <= 4; k++) {
      g.beginPath();
      g.moveTo(0, (k * s) / 4);
      g.lineTo(s, (k * s) / 4);
      g.moveTo((k * s) / 4, 0);
      g.lineTo((k * s) / 4, s);
      g.stroke();
    }
  });
export const makeDirt = () => canvas(256, (g, s) => noise(g, s, [140, 110, 80], 50, 13, 9000));
export const makeGrass = () => canvas(256, (g, s) => noise(g, s, [200, 200, 200], 70, 17, 14000));

/** Faixa tracejada: metade pintada, metade vazia (canal alfa). */
export const makeDashes = () =>
  canvas(64, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, s, s / 2);
  });

/**
 * Um "módulo" de fachada: 4 m de largura por 3,2 m de altura (um andar),
 * parede branca (a cor vem de cada prédio) com uma janela.
 */
export const makeFacade = () =>
  canvas(128, (g, s) => {
    noise(g, s, [236, 236, 236], 18, 23, 3000);
    const wx = s * 0.28, wy = s * 0.22, ww = s * 0.44, wh = s * 0.46;
    g.fillStyle = '#f4f4f4';
    g.fillRect(wx - 4, wy - 4, ww + 8, wh + 10); // moldura
    const grad = g.createLinearGradient(0, wy, 0, wy + wh);
    grad.addColorStop(0, '#5b6f82');
    grad.addColorStop(1, '#2c3a47');
    g.fillStyle = grad;
    g.fillRect(wx, wy, ww, wh);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(wx + 3, wy + 3, ww * 0.35, wh - 6); // reflexo
    g.fillStyle = '#e8e8e8';
    g.fillRect(wx + ww / 2 - 2, wy, 4, wh); // divisória
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(wx - 6, wy + wh + 6, ww + 12, 5); // peitoril
  });

export const makeRoofTiles = () =>
  canvas(128, (g, s) => {
    noise(g, s, [230, 230, 230], 30, 29, 2000);
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 3;
    for (let k = 0; k < 8; k++) {
      g.beginPath();
      g.moveTo(0, (k * s) / 8);
      g.lineTo(s, (k * s) / 8);
      g.stroke();
    }
  });
