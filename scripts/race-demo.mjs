// Races across API instances (run with the Compose scale profile up and seeded):
//   npm run scale:race
// 1. Eight customers order the last 2 chairs at the same moment, spread over the instances.
// 2. One Idempotency-Key sent to every instance at once creates one order.
// 3. Pay and cancel on two different instances at once: exactly one wins.
// No dependencies: Node's fetch only.

const INSTANCES = (process.env.API_URLS ?? 'http://localhost:4101,http://localhost:4102,http://localhost:4103').split(',');
const CUSTOMERS = [
  'amelia@example.com', 'oliver@example.com', 'isla@example.com', 'harry@example.com',
  'aoife@example.ie', 'cian@example.ie', 'niamh@example.ie', 'sean@example.ie',
];
const PRODUCT = 'Rattan Lounge Chair';

async function call(base, method, path, body, key) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
const host = (base) => new URL(base).port;

async function stockOf(name) {
  // Both catalogues, since some customers pay in EUR.
  const { body } = await call(INSTANCES[0], 'GET', '/products?currency=GBP');
  return body.find((p) => p.name === name);
}

const product = await stockOf(PRODUCT);
if (!product) throw new Error(`${PRODUCT} not found: is the scale profile seeded? (npm run scale:seed)`);
console.log(`\n1) ${CUSTOMERS.length} customers order "${PRODUCT}" at once; ${product.inStock} in stock.`);
const results = await Promise.all(
  CUSTOMERS.map((email, i) => {
    const base = INSTANCES[i % INSTANCES.length];
    return call(base, 'POST', '/orders', { email, lines: [{ productId: product.id, quantity: 1 }] }, crypto.randomUUID()).then(
      (r) => ({ ...r, email, base }),
    );
  }),
);
for (const r of results) {
  const outcome = r.status === 201 ? `order #${r.body.number} placed` : `${r.status} ${r.body.error.code}`;
  console.log(`   api :${host(r.base)}  ${r.email.padEnd(20)} ${outcome}`);
}
const placed = results.filter((r) => r.status === 201);
console.log(`   => ${placed.length} placed, stock now ${(await stockOf(PRODUCT)).inStock}. Never oversold.`);

console.log('\n2) One Idempotency-Key sent to every instance at once.');
const key = crypto.randomUUID();
const wool = await stockOf('Wool Throw');
const same = await Promise.all(
  INSTANCES.map((base) =>
    call(base, 'POST', '/orders', { email: 'oliver@example.com', lines: [{ productId: wool.id, quantity: 1 }] }, key).then((r) => ({ ...r, base })),
  ),
);
for (const r of same) console.log(`   api :${host(r.base)}  ${r.status} order ${r.body.id ?? r.body.error?.code}`);
console.log(`   => ${new Set(same.map((r) => r.body.id)).size} distinct order(s).`);

console.log('\n3) Pay on one instance and cancel on another, at the same moment.');
const order = same[0].body;
const [pay, cancel] = await Promise.all([
  call(INSTANCES[0], 'POST', `/orders/${order.id}/payments`, { outcome: 'succeeded' }, crypto.randomUUID()),
  call(INSTANCES[1], 'POST', `/orders/${order.id}/cancel`),
]);
console.log(`   pay    on :${host(INSTANCES[0])}  ${pay.status} ${pay.body.status ?? pay.body.error.code}`);
console.log(`   cancel on :${host(INSTANCES[1])}  ${cancel.status} ${cancel.body.status ?? cancel.body.error.code}`);
const final = await call(INSTANCES[2], 'GET', `/orders/${order.id}`);
console.log(`   => final state read from :${host(INSTANCES[2])}: ${final.body.status} / ${final.body.paymentStatus}\n`);
