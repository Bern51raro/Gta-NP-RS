import * as THREE from 'three';
import { startLoop } from './core/loop';
import { Input } from './core/input';
import { events } from './core/events';
import { Physics } from './physics/physics';
import { Renderer } from './render/renderer';
import { buildTestLevel } from './world/testLevel';
import { Player } from './player/player';
import { ThirdPersonCamera } from './player/thirdPersonCamera';
import { Hud } from './ui/hud';

async function main() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const physics = await Physics.create();
  const gfx = new Renderer(canvas);
  const input = new Input(canvas);
  const hud = new Hud();

  buildTestLevel(gfx.scene, physics);
  const player = new Player(physics, gfx.scene, new THREE.Vector3(0, 0.1, 6));
  const cam = new ThirdPersonCamera(gfx.camera, physics);

  events.on('ponteiro_travado', ({ travado }) => document.body.classList.toggle('locked', travado));

  // Expõe o estado para testes automáticos e depuração no console.
  (window as unknown as { __game: unknown }).__game = { physics, player, cam, gfx, input };

  let time = 0;
  startLoop({
    fixedUpdate(dt) {
      const m = input.consumeMouse();
      cam.addMouse(m.dx, m.dy);
      player.fixedUpdate(dt, input, cam.yaw);
      physics.step(dt);
      input.endStep();
    },
    render(alpha, frameTime) {
      time += frameTime;
      player.syncVisual(alpha, time);
      cam.update(player.position, frameTime, player.collider);
      gfx.followWithSun(player.position);
      gfx.render();
      hud.update(frameTime, gfx.renderer, player);
    },
  });

  document.getElementById('loading')!.classList.add('hidden');
}

main().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Erro ao iniciar o jogo: ' + (err instanceof Error ? err.message : String(err));
});
