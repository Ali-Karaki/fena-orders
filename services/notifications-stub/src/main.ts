import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { EventJob } from './format.js';
import { Mailer } from './mailer.js';

/**
 * Stands in for Fena's Notifications service (plan decision 5, B5): its own process, consuming
 * the `notifications` queue that Orders publishes to. It logs each email instead of sending it.
 * A small HTTP API exposes a fail switch (to show retries) and the last emails.
 */
for (const file of ['.env', '../../.env']) if (existsSync(file)) process.loadEnvFile(file);
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:16379';
const PORT = Number(process.env.STUB_PORT ?? 4200);
const QUEUE = 'notifications';
const PREFIX = 'fena';

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const mailer = new Mailer(redis);

const worker = new Worker<EventJob>(
  QUEUE,
  async (job) => {
    const result = await mailer.handle(job.data, job.attemptsMade + 1);
    if (result !== 'sent') console.log(`${job.data.name} ${job.data.eventId}: ${result}`);
    return result;
  },
  { connection: redis.duplicate(), prefix: PREFIX, concurrency: 5 },
);
worker.on('failed', (job, err) => {
  const left = (job?.opts.attempts ?? 1) - (job?.attemptsMade ?? 0);
  console.warn(`${job?.data.name} ${job?.id} failed: ${err.message}; ${left > 0 ? `${left} retries left` : 'giving up (in the failed set)'}`);
});

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, PUT, OPTIONS',
    'access-control-allow-headers': 'content-type',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

const server = createServer((req, res) => {
  void (async () => {
    try {
      if (req.method === 'OPTIONS') return send(res, 204, null);
      if (req.url === '/health') return send(res, 200, { status: 'ok', redis: await redis.ping() });
      if (req.url === '/emails' && req.method === 'GET') return send(res, 200, await mailer.recent());
      if (req.url === '/fail-switch' && req.method === 'GET') return send(res, 200, { enabled: await mailer.failing() });
      if (req.url === '/fail-switch' && req.method === 'PUT') {
        const { enabled } = await readJson(req);
        if (typeof enabled !== 'boolean') return send(res, 400, { error: 'enabled must be true or false' });
        await mailer.setFailing(enabled);
        console.log(`Fail switch ${enabled ? 'ON: emails will fail and be retried' : 'OFF'}`);
        return send(res, 200, { enabled });
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  })();
});
server.listen(PORT, () => console.log(`Notifications stub: consuming '${QUEUE}', HTTP on http://localhost:${PORT}`));

async function shutdown(): Promise<void> {
  server.close();
  await worker.close();
  await redis.quit();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
