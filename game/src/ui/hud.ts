import type * as THREE from 'three';

/** HUD da fase 0: FPS e posição. Minimapa, dinheiro e estrelas vêm na fase 5. */
export class Hud {
  private readonly stats = document.getElementById('hud-stats')!;
  private frames = 0;
  private elapsed = 0;
  private fps = 0;

  update(frameTime: number, renderer: THREE.WebGLRenderer, player: { position: THREE.Vector3; speed: number }): void {
    this.frames++;
    this.elapsed += frameTime;
    if (this.elapsed < 0.5) return;
    this.fps = Math.round(this.frames / this.elapsed);
    this.frames = 0;
    this.elapsed = 0;
    const p = player.position;
    const info = renderer.info.render;
    this.stats.textContent =
      `${this.fps} FPS · ${info.calls} draw calls · ${(info.triangles / 1000).toFixed(0)}k tri\n` +
      `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}  z ${p.z.toFixed(1)}  ·  ${(player.speed * 3.6).toFixed(0)} km/h`;
  }
}
