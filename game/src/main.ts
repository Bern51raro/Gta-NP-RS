import * as THREE from 'three';
import { startLoop } from './core/loop';
import { Input } from './core/input';
import { events } from './core/events';
import { Physics } from './physics/physics';
import { Renderer } from './render/renderer';
import { buildTestLevel } from './world/testLevel';
import { Player } from './player/player';
import { CharacterModel } from './player/characterModel';
import { IN_CAR, ON_FOOT, ThirdPersonCamera } from './player/thirdPersonCamera';
import { Vehicle } from './vehicles/vehicle';
import { ESPORTIVO } from './vehicles/specs';
import { NEUTRO, type DriveInput } from './vehicles/vehiclePhysics';
import { Hud } from './ui/hud';

/** Distância máxima até a porta para poder entrar no carro (m). */
const ENTER_DISTANCE = 3.0;

async function main() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const physics = await Physics.create();
  const gfx = new Renderer(canvas);
  const input = new Input(canvas);
  const hud = new Hud();

  buildTestLevel(gfx.scene, physics);

  const [character, ...cars] = await Promise.all([
    CharacterModel.load(),
    Vehicle.create(physics, ESPORTIVO, { x: -4, y: 0.4, z: -2 }, 0, 0xb3121b),
    Vehicle.create(physics, ESPORTIVO, { x: 6, y: 0.4, z: -14 }, Math.PI / 2, 0x1d3f8f),
    Vehicle.create(physics, ESPORTIVO, { x: 30, y: 0.4, z: 20 }, -Math.PI / 4, 0xe8e8e8),
  ]);
  for (const car of cars) gfx.scene.add(car.object);

  const player = new Player(physics, gfx.scene, new THREE.Vector3(0, 0.1, 6), character);
  const cam = new ThirdPersonCamera(gfx.camera, physics);
  let driving: Vehicle | null = null;

  events.on('ponteiro_travado', ({ travado }) => document.body.classList.toggle('locked', travado));

  const nearestCar = (): Vehicle | null => {
    let best: Vehicle | null = null;
    let bestD = ENTER_DISTANCE;
    const door = new THREE.Vector3();
    for (const car of cars) {
      const d = car.doorPosition(door).distanceTo(player.position);
      if (d < bestD) (best = car), (bestD = d);
    }
    return best;
  };

  const readDrive = (): DriveInput => ({
    acelerador: input.isDown('frente') ? 1 : 0,
    freio: input.isDown('tras') ? 1 : 0,
    direcao: (input.isDown('direita') ? 1 : 0) - (input.isDown('esquerda') ? 1 : 0),
    freioDeMao: input.isDown('pular'),
  });

  // Expõe o estado para testes automáticos e depuração no console.
  (window as unknown as { __game: unknown }).__game = {
    physics,
    player,
    cam,
    gfx,
    input,
    cars,
    get driving() {
      return driving;
    },
  };

  startLoop({
    fixedUpdate(dt) {
      const m = input.consumeMouse();
      cam.addMouse(m.dx, m.dy);

      if (input.wasPressed('entrar')) {
        if (driving) {
          // Sai pela porta do motorista; se estiver bloqueada, sai por cima
          const exit = driving.doorPosition();
          exit.y = driving.position.y + 0.2;
          player.showAt(exit, driving.yaw);
          events.emit('saiu_do_veiculo', { veiculo: driving.spec.id });
          driving = null;
          cam.setProfile(ON_FOOT);
        } else {
          const car = nearestCar();
          if (car) {
            driving = car;
            player.hide();
            events.emit('entrou_no_veiculo', { veiculo: car.spec.id });
            cam.setProfile(IN_CAR);
          }
        }
      }

      if (driving && input.wasPressed('resetar')) driving.physics.reset();
      if (player.active) player.fixedUpdate(dt, input, cam.yaw);
      for (const car of cars) car.fixedUpdate(dt, car === driving ? readDrive() : { ...NEUTRO, freioDeMao: true });
      physics.step(dt);
      for (const car of cars) car.afterPhysics();
      input.endStep();
    },
    render(alpha, frameTime) {
      for (const car of cars) car.syncVisual(alpha);
      if (driving) {
        cam.update(driving.position, frameTime, driving.physics.collider, driving.yaw);
        gfx.followWithSun(driving.position);
      } else {
        player.syncVisual(alpha, frameTime);
        cam.update(player.position, frameTime, player.collider);
        gfx.followWithSun(player.position);
      }
      gfx.render();
      hud.update(frameTime, gfx.renderer, {
        position: driving ? driving.position : player.position,
        speedKmh: driving ? Math.abs(driving.speedKmh) : player.speed * 3.6,
        prompt: driving ? 'F sair · Espaço freio de mão · R desvirar' : nearestCar() ? 'F entrar no carro' : '',
      });
    },
  });

  document.getElementById('loading')!.classList.add('hidden');
}

main().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Erro ao iniciar o jogo: ' + (err instanceof Error ? err.message : String(err));
});
