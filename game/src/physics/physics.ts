import RAPIER from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER;

export class Physics {
  private constructor(
    readonly rapier: Rapier,
    readonly world: InstanceType<Rapier['World']>,
  ) {}

  static async create(): Promise<Physics> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    return new Physics(RAPIER, world);
  }

  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }
}
