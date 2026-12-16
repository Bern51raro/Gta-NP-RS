import * as THREE from 'three';
import { startLoop } from './core/loop';
import { Input } from './core/input';
import { events } from './core/events';
import { Physics } from './physics/physics';
import { Renderer } from './render/renderer';
import { buildTestLevel } from './world/testLevel';
import { loadCityData } from './world/cityData';
import { buildCity } from './world/cityBuilder';
import { CityKit } from './world/buildingKit';
import { roadSpotsNear } from './world/spawn';
import { placeLandmarks, planLandmarks } from './world/landmarks';
import { Player } from './player/player';
import { CharacterModel } from './player/characterModel';
import { IN_CAR, ON_FOOT, ThirdPersonCamera } from './player/thirdPersonCamera';
import { Vehicle } from './vehicles/vehicle';
import { ESPORTIVO, HATCH, SEDAN } from './vehicles/specs';
import { NEUTRO, type DriveInput } from './vehicles/vehiclePhysics';
import { Hud } from './ui/hud';
import { RoadGraph, ruaDeCarro, ruaDePedestre } from './ai/roadGraph';
import { TrafficSystem, type TrafficCar, type Obstacle } from './ai/traffic';
import { PedestrianSystem, type Threat } from './ai/pedestrians';

/** Distância máxima até a porta para poder entrar no carro (m). */
const ENTER_DISTANCE = 3.0;

async function main() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const physics = await Physics.create();
  const gfx = new Renderer(canvas);
  const input = new Input(canvas);
  const hud = new Hud();

  // ?teste abre o cenário de teste em vez da cidade
  const testMode = new URLSearchParams(location.search).has('teste');
  const loading = document.getElementById('loading')!;
  let spawn = new THREE.Vector3(0, 0.1, 6);
  let cityKit: CityKit | null = null;
  let traffic: TrafficSystem | null = null;
  let peds: PedestrianSystem | null = null;
  let carSpots = [
    { x: -4, y: 0.4, z: -2, yaw: 0 },
    { x: 6, y: 0.4, z: -14, yaw: Math.PI / 2 },
    { x: 30, y: 0.4, z: 20, yaw: -Math.PI / 4 },
  ];
  if (testMode) {
    buildTestLevel(gfx.scene, physics);
  } else {
    loading.textContent = 'Carregando Nova Petrópolis…';
    const [{ city, heights }, kit] = await Promise.all([
      loadCityData(),
      // ?semkit desliga os modelos do kit (para comparar desempenho)
      new URLSearchParams(location.search).has('semkit') ? null : CityKit.load(),
    ]);
    cityKit = kit;
    const marcos = planLandmarks(city);
    const built = buildCity(city, heights, physics, gfx.renderer, { predios: marcos.excluirPredios, circulos: marcos.excluirCirculos }, kit);
    gfx.scene.add(built.group);
    await placeLandmarks(marcos, built.grid, physics, built.group);
    // Começa na Praça das Flores, com carros nas ruas em volta
    const praca = city.marcos.find((m) => m.nome === 'Praça das Flores') ?? { x: 0, z: 0, y: 0 };
    const spots = roadSpotsNear(city, praca.x, praca.z, 140, 7);
    const first = spots.shift();
    spawn = first
      ? // na calçada, à direita da vaga
        new THREE.Vector3(first.x - Math.cos(first.yaw) * 3.4, first.y + 0.6, first.z + Math.sin(first.yaw) * 3.4)
      : new THREE.Vector3(praca.x, built.grid.sample(praca.x, praca.z) + 1, praca.z);
    carSpots = spots.map((s) => ({ x: s.x, y: s.y + 0.6, z: s.z, yaw: s.yaw }));
    // ?semtransito desliga carros e pedestres da IA
    if (!new URLSearchParams(location.search).has('semtransito')) {
      const ruas = RoadGraph.fromCity(city, { incluir: ruaDeCarro, maoUnica: true });
      const calcadas = RoadGraph.fromCity(city, { incluir: ruaDePedestre, maoUnica: false });
      await Promise.all([TrafficSystem.preload(), PedestrianSystem.preload()]);
      traffic = new TrafficSystem(physics, gfx.scene, ruas);
      peds = new PedestrianSystem(gfx.scene, calcadas, (x, z) => built.grid.sample(x, z));
      console.info(`Trânsito: ${ruas.edges.length} trechos de rua, ${calcadas.edges.length} de calçada`);
    }
    console.info(`Cidade: ${built.stats.ruas} ruas, ${built.stats.predios} prédios (${kit?.predios ?? 0} com modelo do kit), ${built.stats.arvores} árvores`);
  }

  // Carros populares nas ruas; o esportivo fica como o "carro raro" da praça
  const carColors = [0xb8bcc2, 0x7a1e22, 0x1d3f8f, 0xe8e8e8, 0x2b2b2b, 0x3f6b4a];
  const carSpecs = [HATCH, SEDAN, ESPORTIVO, HATCH, SEDAN, HATCH];
  const [character, ...cars] = await Promise.all([
    CharacterModel.load(),
    ...carSpots.map((s, i) => Vehicle.create(physics, carSpecs[i % carSpecs.length], { x: s.x, y: s.y, z: s.z }, s.yaw, carColors[i % carColors.length])),
  ]);
  for (const car of cars) gfx.scene.add(car.object);

  const player = new Player(physics, gfx.scene, spawn, character);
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

  /** Carro do trânsito ao alcance, se estiver mais perto que qualquer carro parado. */
  const nearestTraffic = (): TrafficCar | null => {
    const t = traffic?.nearestDoor(player.position, ENTER_DISTANCE) ?? null;
    if (!t) return null;
    const parked = nearestCar();
    if (parked && parked.doorPosition().distanceTo(player.position) < t.doorPosition().distanceTo(player.position)) return null;
    return t;
  };

  const enterCar = (car: Vehicle) => {
    driving = car;
    player.hide();
    events.emit('entrou_no_veiculo', { veiculo: car.spec.id });
    cam.setProfile(IN_CAR);
  };

  // Roubar um carro do trânsito: o motorista desce correndo e o carro vira um carro com física
  let roubando = false;
  const jackCar = (t: TrafficCar) => {
    if (!traffic || roubando) return;
    roubando = true;
    const pos = t.model.object.position.clone();
    const yaw = t.yaw;
    const door = t.doorPosition();
    if (t.motoristaDentro) peds?.spawnFleeing(door.x, door.z, player.position.x, player.position.z);
    traffic.remove(t);
    events.emit('carro_roubado', { x: pos.x, y: pos.y, z: pos.z, veiculo: t.spec.id });
    peds?.panic(pos.x, pos.z, 20);
    player.hide();
    Vehicle.create(physics, t.spec, { x: pos.x, y: pos.y + 0.35, z: pos.z }, yaw, t.color)
      .then((car) => {
        gfx.scene.add(car.object);
        cars.push(car);
        enterCar(car);
      })
      .catch((err) => {
        console.error(err);
        player.showAt(door, yaw);
      })
      .finally(() => (roubando = false));
  };

  if (traffic && peds) {
    const p = peds;
    traffic.onMotoristaSaiu = (x, z, from) => p.spawnFleeing(x, z, from.x, from.z);
    events.on('batida', ({ x, z }) => p.panic(x, z, 30));
  }

  const obstacles: Obstacle[] = [];
  const threats: Threat[] = [];
  const _fwd = new THREE.Vector3();
  const gatherAI = () => {
    obstacles.length = 0;
    threats.length = 0;
    if (player.active) obstacles.push({ x: player.position.x, z: player.position.z, raio: 0.5, jogador: true });
    for (const car of cars) {
      const drv = car === driving;
      obstacles.push({ x: car.position.x, z: car.position.z, raio: car.spec.caixa[0], meioComprimento: car.spec.caixa[2], jogador: drv });
      const v = car.physics.forwardSpeed;
      if (Math.abs(v) > 1) {
        _fwd.set(0, 0, 1).applyQuaternion(car.object.quaternion);
        _fwd.y = 0;
        _fwd.normalize();
        threats.push({ x: car.position.x, z: car.position.z, dx: _fwd.x, dz: _fwd.z, speed: v, meiaLargura: car.spec.caixa[0], meioComprimento: car.spec.caixa[2], jogador: drv });
      }
    }
    if (peds) for (const p of peds.peds) obstacles.push({ x: p.pos.x, z: p.pos.z, raio: 0.4 });
    if (traffic)
      for (const t of traffic.cars)
        if (t.estado === 'batido' && t.speed > 2)
          threats.push({ x: t.x.x, z: t.x.z, dx: t.dir.x, dz: t.dir.z, speed: t.speed, meiaLargura: t.spec.caixa[0], meioComprimento: t.spec.caixa[2], jogador: false });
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
    cityKit,
    player,
    cam,
    gfx,
    input,
    cars,
    get traffic() {
      return traffic;
    },
    get peds() {
      return peds;
    },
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
          const jack = nearestTraffic();
          const car = jack ? null : nearestCar();
          if (jack) jackCar(jack);
          else if (car) enterCar(car);
        }
      }

      if (driving && input.wasPressed('resetar')) driving.physics.reset();
      if (player.active) player.fixedUpdate(dt, input, cam.yaw);
      for (const car of cars) car.fixedUpdate(dt, car === driving ? readDrive() : { ...NEUTRO, freioDeMao: true });
      const focus = driving ? driving.position : player.position;
      if (traffic || peds) gatherAI();
      traffic?.fixedUpdate(dt, focus, obstacles, driving ? driving.physics.collider : null, driving ? driving.position : null);
      peds?.fixedUpdate(dt, focus, threats);
      physics.step(dt);
      for (const car of cars) car.afterPhysics();
      input.endStep();
    },
    render(alpha, frameTime) {
      for (const car of cars) car.syncVisual(alpha);
      traffic?.syncVisual(alpha, frameTime);
      peds?.syncVisual(frameTime, gfx.camera.position);
      if (driving) {
        cam.update(driving.position, frameTime, driving.physics.collider, driving.yaw);
        gfx.followWithSun(driving.position);
      } else {
        player.syncVisual(alpha, frameTime);
        cam.update(player.position, frameTime, player.collider);
        gfx.followWithSun(player.position);
      }
      cityKit?.update(gfx.camera.position);
      gfx.render();
      hud.update(frameTime, gfx.renderer, {
        position: driving ? driving.position : player.position,
        speedKmh: driving ? Math.abs(driving.speedKmh) : player.speed * 3.6,
        prompt: driving
          ? 'F sair · Espaço freio de mão · R desvirar'
          : nearestTraffic()
            ? 'F roubar o carro'
            : nearestCar()
              ? 'F entrar no carro'
              : '',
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
