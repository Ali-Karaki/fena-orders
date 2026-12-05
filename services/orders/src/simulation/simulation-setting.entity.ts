import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A demo switch stored in Postgres, so every worker instance reads the same value (plan G1). */
@Entity('simulation_settings')
export class SimulationSetting {
  @PrimaryColumn('text')
  name: string;

  @Column('boolean')
  enabled: boolean;
}
