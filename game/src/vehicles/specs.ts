/**
 * Ficha técnica de cada modelo de carro. Para adicionar um carro novo:
 * coloque o GLB em public/models/vehicles/ e crie uma ficha aqui.
 * Eixos do veículo: +Z = frente, +X = esquerda do motorista, +Y = cima.
 */
export interface VehicleSpec {
  id: string;
  nome: string;
  /** Caminho do modelo dentro de public/ */
  modelo: string;
  /** O modelo olha para -Z? Então gira 180° para a frente ficar em +Z. */
  modeloOlhaParaMenosZ: boolean;
  /** Nomes dos nós das rodas no GLB: dianteira esq./dir., traseira esq./dir. */
  rodas: { fl: string; fr: string; rl: string; rr: string };
  /** Nome do material da lataria (para trocar a cor). */
  materialLataria?: string;

  massa: number; // kg
  /** Meia-largura, meia-altura e meio-comprimento da caixa de colisão (m). */
  caixa: [number, number, number];
  /** Altura do centro da caixa em relação ao chão (m). */
  alturaCaixa: number;
  /** Altura do centro de massa (m); mais baixo = capota menos. */
  centroDeMassaY: number;

  raioRoda: number; // m
  suspensaoRepouso: number; // m
  suspensaoCurso: number; // m
  rigidezSuspensao: number;
  amortecimentoCompressao: number;
  amortecimentoRetorno: number;
  aderencia: number; // frictionSlip
  aderenciaLateral: number;

  forcaMotor: number; // N por roda motriz
  tracao: 'traseira' | 'dianteira' | 'integral';
  forcaFreio: number;
  forcaFreioDeMao: number;
  estercoMaximo: number; // rad
  velocidadeMaxima: number; // m/s
}

export const ESPORTIVO: VehicleSpec = {
  id: 'esportivo',
  nome: 'Esportivo',
  modelo: 'models/vehicles/esportivo.glb',
  modeloOlhaParaMenosZ: true,
  rodas: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_rl', rr: 'wheel_rr' },
  materialLataria: 'Body_Color',
  massa: 1300,
  caixa: [0.92, 0.32, 2.15],
  alturaCaixa: 0.72,
  centroDeMassaY: 0.45,
  raioRoda: 0.36,
  suspensaoRepouso: 0.32,
  suspensaoCurso: 0.2,
  rigidezSuspensao: 32,
  amortecimentoCompressao: 4.4,
  amortecimentoRetorno: 2.6,
  aderencia: 2.2,
  aderenciaLateral: 1.0,
  forcaMotor: 4200,
  tracao: 'traseira',
  forcaFreio: 60,
  forcaFreioDeMao: 120,
  estercoMaximo: 0.55,
  velocidadeMaxima: 62, // ~220 km/h
};

/** Hatch popular (modelo feito no Blender, tools/blender/np_cars.py). */
export const HATCH: VehicleSpec = {
  id: 'hatch',
  nome: 'Hatch',
  modelo: 'models/vehicles/hatch.glb',
  modeloOlhaParaMenosZ: false,
  rodas: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_rl', rr: 'wheel_rr' },
  materialLataria: 'Body_Color',
  massa: 1000,
  caixa: [0.82, 0.36, 1.95],
  alturaCaixa: 0.72,
  centroDeMassaY: 0.48,
  raioRoda: 0.3,
  suspensaoRepouso: 0.3,
  suspensaoCurso: 0.22,
  rigidezSuspensao: 26,
  amortecimentoCompressao: 4.0,
  amortecimentoRetorno: 2.4,
  aderencia: 1.8,
  aderenciaLateral: 1.0,
  forcaMotor: 2600,
  tracao: 'dianteira',
  forcaFreio: 45,
  forcaFreioDeMao: 100,
  estercoMaximo: 0.6,
  velocidadeMaxima: 46, // ~165 km/h
};

/** Sedã médio, tração traseira (modelo feito no Blender). */
export const SEDAN: VehicleSpec = {
  ...HATCH,
  id: 'sedan',
  nome: 'Sedã',
  modelo: 'models/vehicles/sedan.glb',
  massa: 1180,
  caixa: [0.85, 0.36, 2.22],
  forcaMotor: 3100,
  tracao: 'traseira',
  velocidadeMaxima: 50, // ~180 km/h
};

/** Viatura da polícia: sedã com motor mais forte e giroflex (modelo do Blender). */
export const VIATURA: VehicleSpec = {
  ...SEDAN,
  id: 'viatura',
  nome: 'Viatura',
  modelo: 'models/vehicles/viatura.glb',
  materialLataria: undefined,
  massa: 1350,
  forcaMotor: 4300,
  forcaFreio: 60,
  aderencia: 2.1,
  velocidadeMaxima: 55, // ~200 km/h
};

/** Picape cabine dupla: pesada, tração integral, sobe qualquer ladeira. */
export const PICAPE: VehicleSpec = {
  ...HATCH,
  id: 'picape',
  nome: 'Picape',
  modelo: 'models/vehicles/picape.glb',
  massa: 1900,
  caixa: [0.93, 0.42, 2.6],
  alturaCaixa: 0.85,
  centroDeMassaY: 0.55,
  raioRoda: 0.38,
  suspensaoRepouso: 0.36,
  suspensaoCurso: 0.28,
  rigidezSuspensao: 30,
  forcaMotor: 3600,
  tracao: 'integral',
  forcaFreio: 60,
  estercoMaximo: 0.55,
  velocidadeMaxima: 45,
};

/** SUV alto. */
export const SUV: VehicleSpec = {
  ...PICAPE,
  id: 'suv',
  nome: 'SUV',
  modelo: 'models/vehicles/suv.glb',
  massa: 1750,
  caixa: [0.92, 0.45, 2.3],
  raioRoda: 0.36,
  forcaMotor: 3500,
  velocidadeMaxima: 48,
};

/** Perua de passageiros antiga: lenta e balança nas curvas. */
export const VAN: VehicleSpec = {
  ...HATCH,
  id: 'van',
  nome: 'Perua',
  modelo: 'models/vehicles/van.glb',
  massa: 1300,
  caixa: [0.88, 0.55, 2.15],
  alturaCaixa: 0.95,
  centroDeMassaY: 0.65,
  raioRoda: 0.32,
  forcaMotor: 2200,
  tracao: 'traseira',
  aderenciaLateral: 0.9,
  velocidadeMaxima: 33,
};

/** Clássico arredondado, motor atrás. */
export const CLASSICO: VehicleSpec = {
  ...HATCH,
  id: 'classico',
  nome: 'Clássico',
  modelo: 'models/vehicles/classico.glb',
  massa: 820,
  caixa: [0.75, 0.4, 2.0],
  raioRoda: 0.31,
  forcaMotor: 1900,
  tracao: 'traseira',
  velocidadeMaxima: 36,
};

export const VEHICLE_SPECS = [HATCH, SEDAN, ESPORTIVO, VIATURA, PICAPE, SUV, VAN, CLASSICO];
