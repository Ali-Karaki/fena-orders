import { Logger } from '@nestjs/common';

/**
 * Runs `task` every `intervalMs`, never two at once in this process, until stopped.
 * A failing run is logged and the next one still happens.
 */
export class Periodic {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly name: string,
    private readonly intervalMs: number,
    private readonly task: () => Promise<unknown>,
  ) {
    this.logger = new Logger(name);
  }

  start(): void {
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    void this.tick();
  }

  /** Stops scheduling and waits for a run in progress, so shutdown never cuts a transaction short. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = this.task()
      .then(() => undefined)
      .catch((e: unknown) => this.logger.error(`${this.name} failed: ${e instanceof Error ? e.stack : String(e)}`))
      .finally(() => {
        this.running = null;
      });
    await this.running;
  }
}
