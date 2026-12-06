import { Redis } from 'ioredis';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { renderEmail, type EventJob } from './format.js';
import { Mailer } from './mailer.js';

// Redis database 1, as in the Orders tests.
const redis = new Redis(process.env.TEST_REDIS_URL ?? 'redis://localhost:16379/1');
const logged: string[] = [];
const mailer = new Mailer(redis, (line) => logged.push(line));
afterAll(() => redis.quit());
beforeEach(async () => {
  logged.length = 0;
  const keys = await redis.keys('notifications-stub:*');
  if (keys.length) await redis.del(...keys);
});

const event = (name: string, eventId = 'evt-1'): EventJob => ({
  eventId,
  name,
  occurredAt: '2026-12-09T12:00:00Z',
  payload: {
    orderId: 'o1',
    order: {
      number: 1042,
      customerEmail: 'amelia@example.com',
      currency: 'GBP',
      vatRatePercent: 20,
      coupon: { code: 'SOFA15', discountPercentage: 15 },
      lines: [{ productName: 'Linen Sofa', quantity: 1, backorderedQuantity: 0, totalMinor: 104039 }],
      netMinor: 101999,
      discountMinor: 15300,
      vatMinor: 17340,
      totalMinor: 104039,
    },
  },
});

describe('renderEmail', () => {
  it('writes the order confirmation with lines, discount, VAT and total', () => {
    const email = renderEmail(event('OrderPaid'))!;
    expect(email.to).toBe('amelia@example.com');
    expect(email.subject).toBe('Order #1042 confirmed');
    expect(email.text).toContain('1 x Linen Sofa');
    expect(email.text).toContain('Discount (SOFA15, 15%)  -£153.00');
    expect(email.text).toContain('Total  £1,040.39');
  });

  it('ignores events it does not email about', () => {
    expect(renderEmail(event('OrderCreated'))).toBeNull();
  });
});

describe('Mailer', () => {
  it('sends once per event, even when the event is delivered twice', async () => {
    expect(await mailer.handle(event('OrderPaid'), 1)).toBe('sent');
    expect(await mailer.handle(event('OrderPaid'), 1)).toBe('duplicate');
    expect(logged).toHaveLength(1);
    expect((await mailer.recent()).map((e) => e.subject)).toEqual(['Order #1042 confirmed']);
  });

  it('throws while the fail switch is on, so the queue retries, and sends after it is off', async () => {
    await mailer.setFailing(true);
    await expect(mailer.handle(event('OrderRefunded'), 1)).rejects.toThrow('Simulated email provider outage');
    expect(logged).toHaveLength(0);
    await mailer.setFailing(false);
    expect(await mailer.handle(event('OrderRefunded'), 2)).toBe('sent');
  });
});
