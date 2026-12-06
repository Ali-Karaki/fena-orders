import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { SimulationSetting } from './simulation-setting.entity.js';

export type SwitchName = 'refund_fail';

/** Demo switches in Postgres, so every worker instance sees the same value on each attempt (plan G1). */
export async function isSwitchOn(manager: EntityManager, name: SwitchName): Promise<boolean> {
  const row = await manager.getRepository(SimulationSetting).findOneBy({ name });
  return row?.enabled ?? false;
}

@Injectable()
export class SimulationService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async get(): Promise<{ refundFail: boolean }> {
    return { refundFail: await isSwitchOn(this.db.manager, 'refund_fail') };
  }

  async setRefundFail(enabled: boolean): Promise<{ refundFail: boolean }> {
    await this.db.getRepository(SimulationSetting).upsert({ name: 'refund_fail', enabled }, ['name']);
    return this.get();
  }
}
