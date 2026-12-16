import type * as THREE from 'three';

export interface HudState {
  position: THREE.Vector3;
  speedKmh: number;
  /** Dica de tecla no centro inferior ("F entrar no carro"). */
  prompt: string;
}

/** HUD provisório: FPS, velocímetro e dicas. Minimapa, dinheiro e estrelas vêm depois. */
export class Hud {
  private readonly stats = document.getElementById('hud-stats')!;
  private readonly speed = document.getElementById('hud-speed')!;
  private readonly prompt = document.getElementById('hud-prompt')!;
  private frames = 0;
  private elapsed = 0;
  private lastPrompt = '';

  update(frameTime: number, renderer: THREE.WebGLRenderer, s: HudState): void {
    if (s.prompt !== this.lastPrompt) {
      this.prompt.textContent = s.prompt;
      this.prompt.style.opacity = s.prompt ? '1' : '0';
      this.lastPrompt = s.prompt;
    }
    this.speed.textContent = `${Math.round(s.speedKmh)} km/h`;

    this.frames++;
    this.elapsed += frameTime;
    if (this.elapsed < 0.5) return;
    const fps = Math.round(this.frames / this.elapsed);
    this.frames = 0;
    this.elapsed = 0;
    const p = s.position;
    const info = renderer.info.render;
    this.stats.textContent =
      `${fps} FPS · ${info.calls} draw calls · ${(info.triangles / 1000).toFixed(0)}k tri\n` +
      `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}  z ${p.z.toFixed(1)}`;
  }
}
