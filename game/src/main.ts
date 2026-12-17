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
import { placeDecorations } from './world/decorations';
import { Pickups } from './world/pickups';
import { Player } from './player/player';
import { CharacterModel } from './player/characterModel';
import { IN_CAR, ON_FOOT, ThirdPersonCamera, type CameraProfile } from './player/thirdPersonCamera';
import { Vehicle } from './vehicles/vehicle';
import { CLASSICO, ESPORTIVO, HATCH, PICAPE, SEDAN, SUV, VAN, VEHICLE_SPECS } from './vehicles/specs';
import { Fumaca } from './effects/fumaca';
import { Servicos } from './world/servicos';
import { MenuArmaria } from './ui/armaria';
import { NEUTRO, type DriveInput } from './vehicles/vehiclePhysics';
import { Hud } from './ui/hud';
import { RoadGraph, ruaDeCarro, ruaDePedestre } from './ai/roadGraph';
import { findPath } from './ai/aiDriver';
import { TrafficSystem, type TrafficCar, type Obstacle } from './ai/traffic';
import { PedestrianSystem, type Threat } from './ai/pedestrians';
import { Combat, rayCapsule, type Target } from './combat/combat';
import { ARMAS, Inventory, ORDEM } from './combat/weapons';
import { Wanted, type Crime } from './crime/wanted';
import { PoliceSystem } from './ai/police';
import { Interiors } from './world/interiors';
import { PlayerWeapon } from './player/playerWeapon';
import { Minimap, type Blip } from './ui/minimap';
import { Sound } from './audio/sound';
import { clearSave, loadGame, saveGame, type SaveData } from './core/save';
import type { WeaponId } from './combat/weapons';

/** Distância máxima até a porta para poder entrar no carro (m). */
const ENTER_DISTANCE = 3.0;
/** Câmera de mira: mais perto, por cima do ombro. */
const AIM: CameraProfile = { distance: 2.0, pivotHeight: 1.55, shoulder: 0.75, fov: 50 };
/** Hospital (onde o jogador volta depois de morrer). */
const HOSPITAL = { x: -565, z: -188 };

async function main() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const physics = await Physics.create();
  const gfx = new Renderer(canvas);
  const input = new Input(canvas);
  const hud = new Hud();
  const sound = new Sound();

  // ?teste abre o cenário de teste em vez da cidade
  const testMode = new URLSearchParams(location.search).has('teste');
  const loading = document.getElementById('loading')!;
  let spawn = new THREE.Vector3(0, 0.1, 6);
  let cityKit: CityKit | null = null;
  let traffic: TrafficSystem | null = null;
  let peds: PedestrianSystem | null = null;
  let police: PoliceSystem | null = null;
  let interiors: Interiors | null = null;
  let minimap: Minimap | null = null;
  /** Grafo das ruas (mão dupla) usado pelo GPS */
  let gpsGraph: RoadGraph | null = null;
  let pickups: Pickups | null = null;
  let heightAt = (_x: number, _z: number) => 0;
  /** Ponto na calçada mais perto (para voltar do hospital ou da delegacia). */
  let naCalcada = (x: number, z: number) => new THREE.Vector3(x, heightAt(x, z), z);
  const combat = new Combat(physics, gfx.scene);
  const wanted = new Wanted();
  const fumaca = new Fumaca(gfx.scene);
  const servicos = new Servicos(gfx.scene, fumaca);
  const menuArmaria = new MenuArmaria();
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
    const marcos = planLandmarks(city, heights);
    const built = buildCity(city, heights, physics, gfx.renderer, { predios: marcos.excluirPredios, circulos: marcos.excluirCirculos }, kit);
    gfx.scene.add(built.group);
    heightAt = (x, z) => built.grid.sample(x, z);
    const colocados = await placeLandmarks(marcos, built.grid, physics, built.group);
    // oficina e esconderijo: pontos marcados no modelo (empties do Blender)
    const ponto = (obj: THREE.Object3D | undefined, nome: string, acimaDoChao = true) => {
      const o = obj?.getObjectByName(nome);
      if (!o) return null;
      obj!.updateMatrixWorld(true);
      const v = o.getWorldPosition(new THREE.Vector3());
      if (acimaDoChao) v.y = Math.max(v.y + 0.25, built.grid.sample(v.x, v.z) + 0.05);
      return v;
    };
    const zonaOficina = ponto(colocados.get('Oficina'), 'zona', false);
    if (zonaOficina) servicos.setOficina(zonaOficina);
    const portaCasa = ponto(colocados.get('Esconderijo'), 'porta');
    const vagaCasa = ponto(colocados.get('Esconderijo'), 'garagem');
    if (portaCasa && vagaCasa) servicos.setEsconderijo(portaCasa, vagaCasa);
    const deco = await placeDecorations(city, built.grid, physics, built.group);
    console.info(`Decoração: ${deco.postes} postes, ${deco.bancos} bancos, ${deco.canteiros} canteiros, ${deco.lixeiras} lixeiras, ${deco.hidrantes} hidrantes, ${deco.abrigos} pontos de ônibus, pórtico ${deco.portico ? 'sim' : 'não'}`);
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
      pickups = new Pickups(gfx.scene);
      await pickups.load(calcadas, praca);
      naCalcada = (x, z) => {
        const n = calcadas.nearest(x, z, 150);
        if (!n) return new THREE.Vector3(x, heightAt(x, z), z);
        const smp = calcadas.sample(n.edge, n.s, { x: 0, y: 0, z: 0, dx: 0, dz: 1 });
        return new THREE.Vector3(smp.x, smp.y, smp.z);
      };
      await Promise.all([TrafficSystem.preload(), PedestrianSystem.preload()]);
      traffic = new TrafficSystem(physics, gfx.scene, ruas);
      peds = new PedestrianSystem(gfx.scene, calcadas, (x, z) => built.grid.sample(x, z));
      const ruasPolicia = RoadGraph.fromCity(city, { incluir: ruaDeCarro, maoUnica: false });
      gpsGraph = ruasPolicia;
      await PoliceSystem.preload();
      police = new PoliceSystem(physics, gfx.scene, ruasPolicia, combat, wanted);
      console.info(`Trânsito: ${ruas.edges.length} trechos de rua, ${calcadas.edges.length} de calçada`);
    }
    // Lojas e bancos com porta (interiores)
    interiors = new Interiors(physics, gfx.scene, {
      teleport: (pos, yaw) => {
        player.showAt(pos, yaw);
        cam.yaw = yaw + Math.PI;
      },
      alarme: (tipo, porta) => {
        wanted.commit(tipo === 'banco' ? 'assalto_banco' : 'assalto_loja', porta);
        hud.show('ALARME!', 'A polícia está a caminho', '#ff5050', 3);
      },
      atendenteFerido: (morreu, autor, porta) => {
        if (autor === 'jogador') wanted.commit(morreu ? 'matar_civil' : 'ferir_civil', porta);
      },
      comprar: (l) => abrirArmaria(l.nome),
    });
    await interiors.load(city, RoadGraph.fromCity(city, { incluir: ruaDeCarro, maoUnica: false }), marcos.armarias);
    minimap = new Minimap(city);
    minimap.onDestino = () => {
      recalcular = 0;
    };
    minimap.icones = [
      ...interiors.locais.map((l) => ({ x: l.porta.x, z: l.porta.z, tipo: l.tipo, nome: l.nome })),
      ...city.pois.filter((p) => p.tipo === 'hospital' || p.tipo === 'policia').map((p) => ({ x: p.x, z: p.z, tipo: p.tipo as 'hospital' | 'policia', nome: p.nome })),
      ...city.marcos.map((m) => ({ x: m.x, z: m.z, tipo: 'marco' as const, nome: m.nome })),
      ...(pickups?.lista ?? []).map((p) => ({ x: p.pos.x, z: p.pos.z, tipo: 'arma' as const, nome: '' })),
      ...(servicos.oficina ? [{ x: servicos.oficina.pos.x, z: servicos.oficina.pos.z, tipo: 'oficina' as const, nome: 'Oficina' }] : []),
      ...(servicos.casa ? [{ x: servicos.casa.pos.x, z: servicos.casa.pos.z, tipo: 'esconderijo' as const, nome: 'Esconderijo' }] : []),
    ];
    console.info(`Cidade: ${built.stats.ruas} ruas, ${built.stats.predios} prédios (${kit?.predios ?? 0} com modelo do kit), ${built.stats.arvores} árvores`);
  }

  // Carros populares nas ruas; o esportivo fica como o "carro raro" da praça
  const carColors = [0xb8bcc2, 0x7a1e22, 0x1d3f8f, 0xe8e8e8, 0x2b2b2b, 0x3f6b4a];
  const carSpecs = [HATCH, PICAPE, ESPORTIVO, SUV, SEDAN, CLASSICO, VAN, HATCH];
  const [character, weapon, ...cars] = await Promise.all([
    CharacterModel.load(),
    PlayerWeapon.create(gfx.scene),
    ...carSpots.map((s, i) => Vehicle.create(physics, carSpecs[i % carSpecs.length], { x: s.x, y: s.y, z: s.z }, s.yaw, carColors[i % carColors.length])),
  ]);
  for (const car of cars) gfx.scene.add(car.object);

  const player = new Player(physics, gfx.scene, spawn, character);
  const cam = new ThirdPersonCamera(gfx.camera, physics);
  let driving: Vehicle | null = null;

  // ---------- jogador: vida, dinheiro, armas ----------
  const stats = { vida: 100, colete: 0, dinheiro: 0 };
  const inventory = new Inventory();
  inventory.give('pistola', 45);
  inventory.select('pistola');
  const playerPos = new THREE.Vector3();
  const playerTarget: Target = {
    tipo: 'jogador',
    get vivo() {
      return stats.vida > 0;
    },
    pos: playerPos,
    altura: 1.75,
    raio: 0.35,
    ferir(dano) {
      // dentro do carro a lataria segura parte dos tiros
      if (driving) dano *= 0.5;
      const noColete = Math.min(stats.colete, dano);
      stats.colete -= noColete;
      stats.vida = Math.max(0, stats.vida - (dano - noColete));
      document.body.classList.remove('dano');
      void document.body.offsetWidth;
      document.body.classList.add('dano');
    },
  };
  combat.targets = function* () {
    if (peds) yield* peds.peds;
    if (police) yield* police.targets();
    if (interiors) yield* interiors.targets();
    yield playerTarget;
  };

  /** Onde um crime "aconteceu" para a polícia (a porta, se estiver num interior). */
  const crimePoint = (): THREE.Vector3 => interiors?.atual?.porta ?? (driving ? driving.position : player.position);
  const commit = (c: Crime) => wanted.commit(c, crimePoint());

  let semAviso = false;
  wanted.onChange = (n, antes) => {
    events.emit('procurado', { estrelas: n });
    if (semAviso) return;
    if (n > antes) hud.show('★'.repeat(n), 'Procurado pela polícia', '#ffd23a', 2.5);
    else if (n === 0) hud.show('Despistou a polícia', '', '#9be37a', 2.5);
  };

  // ---------- crimes a partir dos eventos ----------
  let ultimaArma = inventory.atual;
  events.on('tiro_disparado', (e) => {
    if (e.autor === 'policia') {
      peds?.panic(e.x, e.z, 30);
      return;
    }
    if (ARMAS[ultimaArma].corpoACorpo) return;
    peds?.panic(e.x, e.z, 45);
    // alguém ouviu? (pedestres ou policiais por perto)
    const perto = (p: THREE.Vector3, r: number) => Math.hypot(p.x - e.x, p.z - e.z) < r;
    const testemunha = (peds?.peds.some((p) => p.vivo && perto(p.pos, 40)) ?? false) || (police?.officers.some((o) => o.vivo && perto(o.pos, 70)) ?? false);
    if (testemunha) commit('tiro');
  });
  events.on('pessoa_ferida', (e) => {
    peds?.panic(e.x, e.z, 30);
    // policial morto deixa a arma no chão
    if (e.tipo === 'policial' && e.morreu) pickups?.drop(new THREE.Vector3(e.x, e.y, e.z), Math.random() < 0.3 ? 'escopeta' : 'pistola', 12);
    if (e.autor !== 'jogador') return;
    if (e.tipo === 'policial') commit(e.morreu ? 'matar_policial' : 'ferir_policial');
    else if (e.morreu) commit('matar_civil');
    else commit(ARMAS[ultimaArma].corpoACorpo ? 'agressao' : 'ferir_civil');
  });
  events.on('pedestre_atropelado', () => commit('atropelamento'));
  events.on('carro_roubado', () => commit('roubo_carro'));
  events.on('dinheiro', ({ valor, motivo }) => {
    if (motivo.startsWith('Cofre') && !inventory.possui.has('fuzil')) {
      inventory.give('fuzil', 90);
      setTimeout(() => hud.show('Fuzil', 'Tinha um fuzil no cofre', '#fff', 2.5), 2100);
    }
    stats.dinheiro += valor;
    hud.show(`+R$ ${valor.toLocaleString('pt-BR')}`, '', '#9be37a', 2);
  });

  // ---------- pausa (Esc solta o mouse e pausa) ----------
  let pausado = false;
  let jaTravou = false;
  const pausaEl = document.getElementById('pausa')!;
  const salvoEl = document.getElementById('pausa-salvo')!;
  const novoBtn = document.getElementById('pausa-novo')!;
  const setPausa = (on: boolean) => {
    pausado = on;
    pausaEl.classList.toggle('on', on);
    if (on) {
      salvoEl.textContent = ultimoSave ? `Salvo automaticamente há ${Math.max(1, Math.round((performance.now() - ultimoSave) / 60000))} min` : 'O jogo salva sozinho quando você não está sendo procurado';
      novoBtn.textContent = 'Novo jogo';
      novoBtn.classList.remove('perigo');
    }
  };
  events.on('ponteiro_travado', ({ travado }) => {
    document.body.classList.toggle('locked', travado);
    if (travado) {
      jaTravou = true;
      setPausa(false);
    } else if (jaTravou && !mapaAberto && !menuArmaria.aberto) setPausa(true);
  });
  document.getElementById('pausa-continuar')!.addEventListener('click', () => {
    setPausa(false);
    canvas.requestPointerLock?.();
  });
  novoBtn.addEventListener('click', () => {
    if (!novoBtn.classList.contains('perigo')) {
      novoBtn.textContent = 'Apagar o progresso? Clique de novo';
      novoBtn.classList.add('perigo');
      return;
    }
    clearSave();
    salvarDesligado = true;
    location.reload();
  });

  const allCars = (): Vehicle[] => (police ? [...cars, ...police.vehicles] : cars);

  const nearestCar = (): Vehicle | null => {
    let best: Vehicle | null = null;
    let bestD = ENTER_DISTANCE;
    const door = new THREE.Vector3();
    for (const car of allCars()) {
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
    // viatura: deixa de ser da polícia, e no porta-malas tem uma escopeta
    if (police?.release(car)) {
      cars.push(car);
      commit('roubo_carro');
      if (!inventory.possui.has('escopeta')) hud.show('Escopeta', 'Achou uma escopeta na viatura', '#fff', 2.5);
      inventory.give('escopeta', 12);
    }
    driving = car;
    player.hide();
    events.emit('entrou_no_veiculo', { veiculo: car.spec.id });
    cam.setProfile(IN_CAR);
  };

  const exitCar = () => {
    if (!driving) return;
    // Sai pela porta do motorista; se estiver bloqueada, sai por cima
    const exit = driving.doorPosition();
    exit.y = driving.position.y + 0.2;
    player.showAt(exit, driving.yaw);
    events.emit('saiu_do_veiculo', { veiculo: driving.spec.id });
    driving = null;
    cam.setProfile(ON_FOOT);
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

  // ---------- morte e prisão ----------
  let fimDeJogo = 0; // segundos até voltar
  let voltarEm: THREE.Vector3 = spawn;
  const recomecar = (titulo: string, sub: string, cor: string, perda: number, onde: THREE.Vector3) => {
    if (fimDeJogo > 0) return;
    fimDeJogo = 3.5;
    voltarEm = onde;
    const perdeu = Math.round(stats.dinheiro * perda);
    stats.dinheiro -= perdeu;
    hud.show(titulo, `${sub}${perdeu ? ` · −R$ ${perdeu.toLocaleString('pt-BR')}` : ''}`, cor, 3.5);
  };
  const voltar = () => {
    if (driving) exitCar();
    interiors?.reset(tempo);
    semAviso = true;
    wanted.clear();
    semAviso = false;
    police?.clear();
    stats.vida = 100;
    stats.colete = 0;
    const p = testMode ? voltarEm : naCalcada(voltarEm.x, voltarEm.z);
    player.showAt(new THREE.Vector3(p.x, p.y + 0.3, p.z), Math.PI);
    cam.yaw = 0;
    cam.setProfile(ON_FOOT);
  };
  if (police)
    police.onPreso = () => {
      inventory.clear();
      recomecar('PRESO', 'Perdeu as armas', '#7fb2ff', 0.15, spawn);
    };

  const obstacles: Obstacle[] = [];
  const threats: Threat[] = [];
  const _fwd = new THREE.Vector3();
  const gatherAI = () => {
    obstacles.length = 0;
    threats.length = 0;
    if (player.active && !interiors?.dentro) obstacles.push({ x: player.position.x, z: player.position.z, raio: 0.5, jogador: true });
    for (const car of allCars()) {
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
    if (police) for (const o of police.officers) if (o.vivo) obstacles.push({ x: o.pos.x, z: o.pos.z, raio: 0.4 });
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

  let mapaAberto = false;
  const abrirMapa = (abrir: boolean) => {
    if (!minimap || abrir === mapaAberto || pausado || menuArmaria.aberto) return;
    mapaAberto = abrir;
    if (abrir) {
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (jaTravou) canvas.requestPointerLock?.();
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat) abrirMapa(!mapaAberto);
    else if (e.code === 'Escape' && mapaAberto) abrirMapa(false);
  });

  // ---------- loja de armas ----------
  function abrirArmaria(nome: string) {
    if (menuArmaria.aberto) return;
    if (document.pointerLockElement) document.exitPointerLock();
    menuArmaria.abrir(nome, () => ({ dinheiro: stats.dinheiro, possui: (id) => inventory.possui.has(id), colete: stats.colete }));
  }
  menuArmaria.onFechar = () => {
    if (jaTravou) canvas.requestPointerLock?.();
  };
  menuArmaria.onComprar = (it, municao) => {
    const preco = municao ? it.precoMunicao : it.preco;
    if (stats.dinheiro < preco) return `Falta R$ ${(preco - stats.dinheiro).toLocaleString('pt-BR')}`;
    stats.dinheiro -= preco;
    sound.dinheiro();
    if (it.id === 'colete') {
      stats.colete = 100;
      return 'Colete novo vestido';
    }
    const nova = !inventory.possui.has(it.id);
    inventory.give(it.id, it.balas);
    if (nova) inventory.select(it.id);
    return nova ? `Comprou: ${ARMAS[it.id].nome}` : `+${it.balas} balas de ${ARMAS[it.id].nome}`;
  };

  // ---------- GPS: caminho pelas ruas até o destino marcado no mapa ----------
  let rota: number[] | null = null;
  let recalcular = 0;
  const calcRota = () => {
    const d = minimap?.destino;
    const g = gpsGraph;
    if (!d || !g) {
      rota = null;
      return;
    }
    const o = interiors?.atual?.porta ?? playerPos;
    if (Math.hypot(d.x - o.x, d.z - o.z) < 18) {
      minimap!.marcar(null);
      hud.show('Você chegou', '', '#ffd23a', 2);
      rota = null;
      return;
    }
    const yaw = driving ? driving.yaw : undefined;
    const a = g.nearest(o.x, o.z, 200, yaw);
    const b = g.nearest(d.x, d.z, 400);
    if (!a || !b) {
      rota = [o.x, o.z, d.x, d.z];
      return;
    }
    const ea = g.edges[a.edge], eb = g.edges[b.edge];
    const path = a.edge === b.edge && b.s >= a.s ? [] : findPath(g, ea.para, eb.de, 30000);
    const pts: number[] = [o.x, o.z];
    if (a.edge === b.edge && b.s >= a.s) {
      for (let j = 0; j < ea.acum.length; j++) if (ea.acum[j] > a.s && ea.acum[j] < b.s) pts.push(ea.pts[j * 3], ea.pts[j * 3 + 2]);
    } else {
      for (let j = 0; j < ea.acum.length; j++) if (ea.acum[j] > a.s) pts.push(ea.pts[j * 3], ea.pts[j * 3 + 2]);
      for (const e of path ?? []) {
        const p = g.edges[e].pts;
        for (let j = 3; j < p.length; j += 3) pts.push(p[j], p[j + 2]);
      }
      for (let j = 0; j < eb.acum.length; j++) if (eb.acum[j] <= b.s) pts.push(eb.pts[j * 3], eb.pts[j * 3 + 2]);
    }
    pts.push(d.x, d.z);
    rota = pts;
  };
  const blips: Blip[] = [];

  // ---------- mira e tiro ----------
  let tempo = 0;
  let mirando = false;
  let poseTiro = 0; // atirar sem mirar segura a pose por um instante
  const aimDir = new THREE.Vector3(0, 0, -1);
  const peito = new THREE.Vector3();
  const alvoMira = new THREE.Vector3();
  const tiroDir = new THREE.Vector3();
  const boca = new THREE.Vector3();

  /** Ponto do mundo no centro da tela (para onde a bala vai). */
  const pontoMirado = (out: THREE.Vector3): THREE.Vector3 => {
    const o = gfx.camera.position;
    let t = combat.worldDistance(o, aimDir, 150, player.collider);
    for (const alvo of combat.targets()) {
      if (alvo === playerTarget || !alvo.vivo) continue;
      const h = rayCapsule(o, aimDir, alvo.pos, alvo.altura, alvo.raio, t);
      if (h !== null && h < t) t = h;
    }
    return out.copy(o).addScaledVector(aimDir, t);
  };

  const updateCombat = (dt: number) => {
    inventory.update(dt);
    poseTiro = Math.max(0, poseTiro - dt);
    const aPe = player.active && fimDeJogo <= 0;
    if (!aPe) {
      mirando = false;
      player.aimYaw = null;
      player.setAim(null);
      return;
    }
    // 1 a 8 escolhem a arma pela ordem (1 soco, 2 faca, 3 pistola…)
    for (let i = 0; i < 8; i++) if (input.wasPressed(`arma${i + 1}` as 'arma1')) inventory.select(ORDEM[i]);
    if (input.wasPressed('armaAnterior')) inventory.cycle(-1);
    if (input.wasPressed('proximaArma')) inventory.cycle(1);
    if (input.wasPressed('resetar')) inventory.reload();

    gfx.camera.getWorldDirection(aimDir);
    const def = inventory.def;
    const quer = def.automatica ? input.isDown('atirar') : input.wasPressed('atirar');
    const segurandoMira = input.isDown('mirar');
    if (quer && !def.corpoACorpo) poseTiro = 0.6;
    mirando = !def.corpoACorpo && (segurandoMira || poseTiro > 0);
    cam.setProfile(segurandoMira && !def.corpoACorpo ? (def.fovMira ? { ...AIM, fov: def.fovMira, distance: 1.4 } : AIM) : ON_FOOT);
    player.aimYaw = mirando ? Math.atan2(aimDir.x, aimDir.z) : null;
    player.setAim(mirando ? aimDir : null);

    if (quer && inventory.tryFire()) {
      ultimaArma = def.id;
      peito.copy(player.position).setY(player.position.y + 1.45);
      if (def.corpoACorpo) {
        const f = player.facingYaw;
        tiroDir.set(Math.sin(f), 0, Math.cos(f));
        combat.fire(peito, tiroDir, def, 'jogador', player.collider, playerTarget);
      } else {
        pontoMirado(alvoMira);
        tiroDir.subVectors(alvoMira, peito).normalize();
        // sem mirar o tiro sai menos preciso
        if (!segurandoMira) tiroDir.x += (Math.random() - 0.5) * 0.04;
        combat.fire(peito, tiroDir.normalize(), def, 'jogador', player.collider, playerTarget, weapon.muzzle(boca));
      }
    }
  };

  // ---------- salvar ----------
  let ultimoSave = 0;
  let salvarDesligado = testMode || new URLSearchParams(location.search).has('novo');
  let proximoSave = 20;
  const podeSalvar = () => !salvarDesligado && (driving !== null || (player.active && player.grounded)) && wanted.estrelas === 0 && !interiors?.dentro && fimDeJogo <= 0 && stats.vida > 0;
  const salvar = (): boolean => {
    if (!podeSalvar()) return false;
    const onde = driving ? driving.position : player.position;
    const fechados: Record<string, number> = {};
    for (const l of interiors?.locais ?? []) if (l.fechadoAte > tempo && Number.isFinite(l.fechadoAte)) fechados[l.nome + '@' + Math.round(l.porta.x)] = l.fechadoAte;
    const d: SaveData = {
      versao: 1,
      dinheiro: stats.dinheiro,
      vida: stats.vida,
      colete: stats.colete,
      armas: [...inventory.possui].filter((w) => w !== 'soco').map((id) => ({ id, pente: inventory.pente[id], reserva: inventory.reserva[id] })),
      arma: inventory.atual,
      pos: { x: onde.x, y: onde.y, z: onde.z, yaw: driving ? driving.yaw : player.facingYaw },
      fechados,
      tempoDeJogo: tempo,
      quando: Date.now(),
    };
    const guardado = servicos.carroNaGaragem(cars);
    if (guardado && guardado !== driving) d.garagem = { id: guardado.spec.id, cor: guardado.cor };
    const ok = saveGame(d);
    if (ok) ultimoSave = performance.now();
    return ok;
  };
  const carregar = () => {
    if (salvarDesligado) return;
    const d = loadGame();
    if (!d) return;
    stats.dinheiro = d.dinheiro;
    stats.vida = Math.max(30, d.vida);
    stats.colete = d.colete;
    inventory.clear();
    for (const a of d.armas) {
      if (!(a.id in ARMAS)) continue;
      inventory.give(a.id as WeaponId, 0);
      if (ARMAS[a.id as WeaponId].corpoACorpo) continue;
      inventory.pente[a.id] = a.pente ?? 0;
      inventory.reserva[a.id] = a.reserva ?? 0;
    }
    inventory.select(d.arma);
    tempo = d.tempoDeJogo;
    for (const l of interiors?.locais ?? []) {
      const f = d.fechados[l.nome + '@' + Math.round(l.porta.x)];
      if (f) l.fechadoAte = f;
    }
    player.showAt(new THREE.Vector3(d.pos.x, d.pos.y + 0.3, d.pos.z), d.pos.yaw);
    cam.yaw = d.pos.yaw + Math.PI;
    // o carro guardado na garagem do esconderijo volta para a vaga
    const spec = VEHICLE_SPECS.find((v) => v.id === d.garagem?.id);
    const vaga = servicos.garagem?.pos;
    if (spec && vaga && d.garagem) {
      const casa = servicos.casa!.pos;
      const yaw = Math.atan2(casa.x - vaga.x, casa.z - vaga.z);
      void Vehicle.create(physics, spec, { x: vaga.x, y: vaga.y + 0.6, z: vaga.z }, yaw, d.garagem.cor).then((car) => {
        gfx.scene.add(car.object);
        cars.push(car);
      });
    }
    ultimoSave = performance.now();
    hud.show('Bem-vindo de volta', `R$ ${stats.dinheiro.toLocaleString('pt-BR')}`, '#fff', 2.5);
  };
  window.addEventListener('pagehide', () => void salvar());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) salvar();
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
    combat,
    wanted,
    stats,
    inventory,
    playerTarget,
    salvar,
    sound,
    get pickups() {
      return pickups;
    },
    servicos,
    fumaca,
    menuArmaria,
    get minimap() {
      return minimap;
    },
    get traffic() {
      return traffic;
    },
    get peds() {
      return peds;
    },
    get police() {
      return police;
    },
    get interiors() {
      return interiors;
    },
    get driving() {
      return driving;
    },
  };

  let motorAvisado = false;
  carregar();

  startLoop({
    fixedUpdate(dt) {
      const m = input.consumeMouse();
      if (pausado) {
        input.endStep();
        return;
      }
      tempo += dt;
      recalcular -= dt;
      if (recalcular <= 0) {
        recalcular = 1.2;
        calcRota();
      }
      if (menuArmaria.aberto) {
        input.endStep();
        return;
      }
      if (mapaAberto) {
        // mapa aberto: o jogo espera; WASD move o mapa
        const mx = (input.isDown('direita') ? 1 : 0) - (input.isDown('esquerda') ? 1 : 0);
        const mz = (input.isDown('tras') ? 1 : 0) - (input.isDown('frente') ? 1 : 0);
        if (mx || mz) minimap?.moverVista(mx * 8, mz * 8);
        input.endStep();
        return;
      }
      cam.addMouse(m.dx, m.dy);
      proximoSave -= dt;
      if (proximoSave <= 0) {
        proximoSave = 20;
        salvar();
      }

      // morto ou preso: espera e volta
      if (fimDeJogo > 0) {
        fimDeJogo -= dt;
        if (fimDeJogo <= 0) voltar();
      } else if (stats.vida <= 0) {
        if (driving) exitCar();
        recomecar('MORREU', 'Acordou no hospital', '#ff4040', 0.1, new THREE.Vector3(HOSPITAL.x, 0, HOSPITAL.z));
      }
      const vivo = fimDeJogo <= 0;

      // lojas e bancos (antes do carro: o F da porta tem prioridade)
      let usouF = false;
      if (interiors && vivo) {
        const lojaAntes = interiors.atual;
        const ganho = interiors.fixedUpdate(dt, {
          pos: player.position,
          aPe: player.active,
          mira: mirando && !ARMAS[inventory.atual].corpoACorpo ? { origem: gfx.camera.position.clone(), dir: aimDir.clone() } : null,
          interagir: input.wasPressed('entrar'),
          segurando: input.isDown('entrar'),
          tempo,
          armado: !ARMAS[inventory.atual].corpoACorpo,
        });
        void ganho; // o dinheiro chega pelo evento 'dinheiro'
        usouF = interiors.atual !== lojaAntes || (interiors.dentro && input.isDown('entrar'));
      }

      // oficina e esconderijo
      if (vivo && !interiors?.dentro) {
        const r = servicos.fixedUpdate(dt, {
          aPe: player.active,
          pos: player.position,
          carro: driving,
          interagir: !usouF && input.wasPressed('entrar'),
          dinheiro: stats.dinheiro,
          estrelas: wanted.estrelas,
        });
        if (r?.tipo === 'oficina') {
          stats.dinheiro -= r.preco;
          if (r.estrelas > 0) {
            semAviso = true;
            wanted.clear();
            semAviso = false;
            police?.clear();
          }
          hud.show('Novo em folha', r.estrelas > 0 ? `Pintura nova: a polícia perdeu sua pista · −R$ ${r.preco}` : `Conserto e pintura · −R$ ${r.preco}`, '#9be37a', 3);
          sound.dinheiro();
        } else if (r?.tipo === 'salvar') {
          usouF = true;
          stats.vida = 100;
          const ok = salvar();
          hud.show(ok ? 'Jogo salvo' : 'Não deu para salvar agora', ok ? 'Descansou no esconderijo' : '', ok ? '#9be37a' : '#ff8070', 2.5);
        }
      }

      if (vivo && !usouF && input.wasPressed('entrar')) {
        if (driving) exitCar();
        else if (!interiors?.dentro) {
          const jack = nearestTraffic();
          const car = jack ? null : nearestCar();
          if (jack) jackCar(jack);
          else if (car) enterCar(car);
        }
      }

      if (driving && input.wasPressed('resetar')) driving.physics.reset();
      updateCombat(dt);
      if (player.active && vivo) player.fixedUpdate(dt, input, cam.yaw);
      for (const car of cars) car.fixedUpdate(dt, car === driving && vivo && car !== servicos.carroTravado ? readDrive() : { ...NEUTRO, freioDeMao: true });
      if (driving && driving.vida <= 0 && !motorAvisado) {
        motorAvisado = true;
        hud.show('O motor fundiu', 'Leve outro carro ou vá à oficina', '#ff8070', 3);
      } else if (driving && driving.vida > 0) motorAvisado = false;

      // onde o jogador "está" para o mundo lá fora
      playerPos.copy(driving ? driving.position : player.position);
      const focus = interiors?.atual?.porta ?? playerPos;
      if (traffic || peds || police) gatherAI();
      traffic?.fixedUpdate(dt, focus, obstacles, driving ? driving.physics.collider : null, driving ? driving.position : null);
      peds?.fixedUpdate(dt, focus, threats);
      if (police && vivo) {
        police.fixedUpdate(dt, {
          pos: focus,
          carro: driving,
          velocidade: driving ? Math.abs(driving.physics.forwardSpeed) : player.speed,
          colisor: driving ? driving.physics.collider : player.collider,
          alvo: playerTarget,
          dentro: !!interiors?.dentro,
        });
      }
      wanted.update(dt, focus, police?.visto ?? false);
      // pegar armas, coletes e kits de vida
      if (pickups) {
        const pegos = pickups.update(dt, vivo && !interiors?.dentro ? playerPos : null, (t) => (t === 'vida' ? stats.vida < 100 : t === 'colete' ? stats.colete < 100 : true));
        for (const { tipo, qtd } of pegos) {
          if (tipo === 'vida') stats.vida = Math.min(100, stats.vida + qtd);
          else if (tipo === 'colete') stats.colete = Math.min(100, stats.colete + qtd);
          else {
            const nova = !inventory.possui.has(tipo);
            inventory.give(tipo, qtd);
            if (nova && !driving) inventory.select(tipo);
          }
          hud.show(pickups.nome(tipo), tipo === 'vida' || tipo === 'colete' ? `+${qtd}` : qtd ? `+${qtd} balas` : '', '#fff', 1.8);
          sound.dinheiro();
        }
      }
      physics.step(dt);
      for (const car of cars) car.afterPhysics();
      police?.afterPhysics();
      input.endStep();
    },
    render(alpha, ft) {
      const frameTime = pausado ? 0 : ft;
      for (const car of cars) car.syncVisual(alpha);
      traffic?.syncVisual(alpha, frameTime);
      peds?.syncVisual(frameTime, gfx.camera.position);
      police?.syncVisual(alpha, frameTime);
      interiors?.syncVisual(frameTime, gfx.camera.position);
      servicos.syncVisual(gfx.camera.position);
      // fumaça do motor dos carros batidos
      if (frameTime > 0)
        for (const car of allCars()) {
          if (car.vida >= 45 || car.position.distanceTo(gfx.camera.position) > 120) continue;
          const chance = car.vida <= 0 ? 0.9 : car.vida < 20 ? 0.5 : 0.2;
          if (Math.random() < chance) fumaca.emit(car.motorPosition(), car.vida < 20 ? 0x3a3a3a : 0xbdbdbd, car.vida < 20 ? 0.9 : 0.6);
        }
      fumaca.update(frameTime);
      if (driving) {
        cam.update(driving.position, frameTime, driving.physics.collider, driving.yaw);
        gfx.followWithSun(driving.position);
      } else {
        player.syncVisual(alpha, frameTime);
        cam.update(player.position, frameTime, player.collider);
        gfx.followWithSun(player.position);
      }
      weapon.set(inventory.atual);
      weapon.update(player.handPosition(), player.facingYaw, mirando ? aimDir : null, player.active);
      combat.update(frameTime);
      cityKit?.update(gfx.camera.position);
      gfx.render();
      if (minimap) {
        blips.length = 0;
        if (police) {
          for (const c of police.cars) blips.push({ x: c.vehicle.position.x, z: c.vehicle.position.z, cor: 'sirene', r: 5 });
          for (const o of police.officers) if (o.vivo) blips.push({ x: o.pos.x, z: o.pos.z, cor: '#3d7bff', r: 3.5 });
        }
        const fora = interiors?.atual?.porta;
        minimap.update(frameTime, {
          x: fora ? fora.x : playerPos.x,
          z: fora ? fora.z : playerPos.z,
          yaw: driving ? driving.yaw : player.facingYaw,
          camYaw: cam.yaw,
          alcance: driving ? 110 + Math.min(90, Math.abs(driving.speedKmh)) : 90,
          policia: blips,
          busca: wanted.estrelas > 0 && !(police?.visto ?? false) ? { x: wanted.ultimaVista.x, z: wanted.ultimaVista.z, r: wanted.raioBusca } : null,
          grande: mapaAberto,
          rota,
        });
      }
      // som: motor com marchas, sirene da viatura mais perto, alarme
      let sirene: number | null = null;
      if (police) for (const c of police.cars) {
        const d = c.vehicle.position.distanceTo(gfx.camera.position);
        if (sirene === null || d < sirene) sirene = d;
      }
      let motor: { rpm: number; carga: number } | null = null;
      if (driving) {
        const v = Math.abs(driving.physics.forwardSpeed);
        const marcha = Math.min(4, Math.floor(v / 11));
        const faixa = marcha === 4 ? Math.min(1, (v - 44) / 20) : (v - marcha * 11) / 11;
        motor = { rpm: 0.15 + 0.85 * faixa, carga: input.isDown('frente') ? 1 : 0.2 };
      }
      sound.update(ft, { x: gfx.camera.position.x, y: gfx.camera.position.y, z: gfx.camera.position.z, yaw: cam.yaw }, { motor, sirene: interiors?.dentro ? null : sirene, alarme: !!interiors?.alarmeTocando }, pausado);
      const def = ARMAS[inventory.atual];
      hud.update(ft, gfx.renderer, {
        position: playerPos,
        speedKmh: driving ? Math.abs(driving.speedKmh) : player.speed * 3.6,
        prompt:
          fimDeJogo > 0
            ? ''
            : interiors?.prompt
              ? interiors.prompt
              : servicos.prompt
                ? servicos.prompt
                : driving
                ? 'F sair · Espaço freio de mão · R desvirar'
                : nearestTraffic()
                  ? 'F roubar o carro'
                  : nearestCar()
                    ? police?.vehicles.includes(nearestCar()!)
                      ? 'F roubar a viatura'
                      : 'F entrar no carro'
                    : '',
        estrelas: wanted.estrelas,
        sumindo: wanted.estrelas > 0 && !(police?.visto ?? false),
        dinheiro: stats.dinheiro,
        vida: stats.vida,
        colete: stats.colete,
        arma: driving && driving.vida < 100 ? `${def.nome} · carro ${Math.round(driving.vida)}%` : def.nome,
        municao: def.corpoACorpo ? '' : inventory.recarregandoAgora ? 'recarregando…' : `${inventory.pente[def.id]} / ${inventory.reserva[def.id]}`,
        mirando: mirando && input.isDown('mirar'),
        assalto: interiors?.progresso ?? -1,
        noCarro: !!driving,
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
