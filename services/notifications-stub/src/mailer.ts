import type { Redis } from 'ioredis';
import { renderEmail, type Email, type EventJob } from './format.js';

/**
 * The stub's own state, kept in its own Redis keys (Orders never writes them):
 * the fail switch, the event ids already emailed, and the last emails "sent".
 */
const KEY = {
  fail: 'notifications-stub:fail',
  sent: (eventId: string) => `notifications-stub:sent:${eventId}`,
  outbox: 'notifications-stub:emails',
};
const KEEP_EMAILS = 50;
const DEDUPE_SECONDS = 7 * 24 * 3600;

export class Mailer {
  constructor(
    private readonly redis: Redis,
    private readonly log: (line: string) => void = console.log,
  ) {}

  async failing(): Promise<boolean> {
    return (await this.redis.get(KEY.fail)) === '1';
  }

  async setFailing(enabled: boolean): Promise<void> {
    await this.redis.set(KEY.fail, enabled ? '1' : '0');
  }

  async recent(): Promise<Email[]> {
    return (await this.redis.lrange(KEY.outbox, 0, KEEP_EMAILS - 1)).map((s) => JSON.parse(s) as Email);
  }

  /**
   * Handles one event. Throws while the fail switch is on, so the queue retries it with
   * backoff. An event already emailed is skipped, so a redelivery does not email twice.
   */
  async handle(job: EventJob, attempt: number): Promise<'sent' | 'duplicate' | 'ignored'> {
    const email = renderEmail(job);
    if (!email) return 'ignored';
    if (await this.redis.exists(KEY.sent(job.eventId))) return 'duplicate';
    if (await this.failing()) {
      throw new Error(`Simulated email provider outage (attempt ${attempt}, event ${job.eventId})`);
    }
    this.log(`EMAIL to ${email.to}: ${email.subject}\n${email.text}`);
    await this.redis
      .multi()
      .set(KEY.sent(job.eventId), '1', 'EX', DEDUPE_SECONDS)
      .lpush(KEY.outbox, JSON.stringify(email))
      .ltrim(KEY.outbox, 0, KEEP_EMAILS - 1)
      .exec();
    return 'sent';
  }
}
