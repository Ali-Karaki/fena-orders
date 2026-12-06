import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { TestApp } from './app.js';

export const api = (t: TestApp) => request(t.app.getHttpServer());

export async function placeOrder(t: TestApp, body: object): Promise<{ id: string; [k: string]: unknown }> {
  const res = await api(t).post('/orders').set('Idempotency-Key', randomUUID()).send(body);
  if (res.status !== 201) throw new Error(`placeOrder: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export const pay = (t: TestApp, id: string, outcome: 'succeeded' | 'failed', key: string = randomUUID()) =>
  api(t).post(`/orders/${id}/payments`).set('Idempotency-Key', key).send({ outcome });

export const cancel = (t: TestApp, id: string) => api(t).post(`/orders/${id}/cancel`).send();

/** Moves an order's payment window into the past, as if 10 minutes had gone by. */
export const makeDue = (t: TestApp, id: string) =>
  t.db.query(`UPDATE orders SET expires_at = now() - interval '1 second' WHERE id = $1`, [id]);
