import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep dotenv from reading the repository .env: all config below is test-only.
process.env.DOTENV_CONFIG_PATH = path.join(os.tmpdir(), 'ccjaouhara-order-access-test.env');
process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.ADMIN_PASSWORD = 'test-admin-password';
process.env.ADMIN_SESSION_SECRET = 'test-order-access-session-secret';

type DbRow = Record<string, any> & { id: string; status: string };

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverSource = fs.readFileSync(path.join(packageRoot, 'server.ts'), 'utf8');
const serverDBSource = fs.readFileSync(path.join(packageRoot, 'serverDB.ts'), 'utf8');
const cartSource = fs.readFileSync(path.join(packageRoot, 'src/pages/Cart.tsx'), 'utf8');
const confirmationSource = fs.readFileSync(path.join(packageRoot, 'src/pages/OrderConfirmation.tsx'), 'utf8');
const trackSource = fs.readFileSync(path.join(packageRoot, 'src/pages/TrackOrder.tsx'), 'utf8');
const adminSource = fs.readFileSync(path.join(packageRoot, 'src/pages/AdminDashboard.tsx'), 'utf8');
const appSource = fs.readFileSync(path.join(packageRoot, 'src/App.tsx'), 'utf8');
const footerSource = fs.readFileSync(path.join(packageRoot, 'src/components/Footer.tsx'), 'utf8');
const migrationSource = fs.readFileSync(
  path.join(packageRoot, 'supabase/migrations/20261129010000_secure_order_access.sql'),
  'utf8'
);

// --- Static guards ----------------------------------------------------------
assert.match(serverSource, /randomBytes\(32\)\.toString\('base64url'\)/);
assert.match(serverSource, /createHash\('sha256'\)/);
assert.match(serverSource, /timingSafeEqual/);
assert.ok(!serverSource.includes('req.query.email'), 'public lookup must ignore email query params');
assert.match(serverSource, /app\.get\('\/api\/orders\/:id', rateLimit\(50/);
assert.ok(serverSource.includes("res.set('Cache-Control', 'no-store')"));
assert.ok(
  !/onPageChange\('order-confirmation'[\s\S]{0,160}email/.test(cartSource),
  'cart must not put email in navigation params'
);
assert.ok(!confirmationSource.includes("urlParams.get('email')"), 'confirmation must not read email from URL');
assert.ok(!confirmationSource.includes('accessCode'), 'thank-you page must not show or read an access code');
assert.ok(!confirmationSource.includes('estimatedDelivery'), 'thank-you page must not show an estimated delivery');
assert.ok(!/5\s*[–-]\s*7/.test(confirmationSource), 'thank-you page must not promise a 5-7 day delivery');
assert.match(confirmationSource, /\.get\('orderId'\)/, 'thank-you page must read the dynamic order ID');
assert.match(
  confirmationSource,
  /encodeURIComponent\(t\('orderConfirmation\.whatsappMessage', \{ orderId \}\)\)/,
  'WhatsApp URL must encode the dynamic order ID'
);
assert.ok(!confirmationSource.includes('/api/orders/'), 'thank-you page must not perform a public order lookup');
assert.ok(!trackSource.includes('/api/orders/'), 'support page must not expose a public order lookup');
assert.ok(!trackSource.includes('X-Order-Access-Token'), 'support page must not ask for an access code');
assert.ok(!trackSource.includes('emailLabel'), 'support page must not ask for email');
assert.ok(!footerSource.includes("'/track-order'"), 'no public track-order navigation link may be exposed');
assert.ok(!appSource.includes("case 'track-order':"), 'no public track-order navigation action may be exposed');
assert.ok(!appSource.includes("params.set('email'"), 'legacy URL handler must not forward email');
assert.ok(migrationSource.includes('access_token_hash'));
assert.ok(migrationSource.includes('p_access_token_hash'));
assert.ok(!migrationSource.includes('alter column access_token_hash set not null'), 'legacy orders must remain migratable');

// Admin recovery + replay UX guards.
assert.match(
  serverSource,
  /app\.post\(\s*'\/api\/admin\/orders\/:id\/access-token\/rotate'[\s\S]{0,220}requireAdmin/,
  'rotation endpoint must be admin-only'
);
assert.match(
  serverSource,
  /rateLimit\(10, 15 \* 60 \* 1000, 'orders-rotate-access'\)/,
  'rotation endpoint must be rate limited'
);
assert.match(serverSource, /function rateLimit\(maxRequests: number, windowMs: number, label: string\)/);
assert.ok(serverSource.includes('const bucketKey = `${label}:${ip}`'), 'rate-limit buckets must be endpoint-scoped');
assert.match(serverDBSource, /export async function rotateOrderAccessTokenHash/);
assert.ok(serverDBSource.includes('.update({ access_token_hash: accessTokenHash })'), 'rotation must write only the digest');
assert.ok(adminSource.includes('access-token/rotate'), 'admin UI must call the rotation endpoint');
assert.ok(adminSource.includes('rotateAccessConfirm'), 'admin must confirm rotation explicitly');
assert.ok(adminSource.includes('rotateAccessHelp'), 'admin must be told to verify identity by phone');
assert.ok(cartSource.includes('cart.accessCodeNotice'), 'checkout must show the support-led notice');
assert.ok(trackSource.includes('trackOrder.whatsappMessage'), 'support page must use the contact-support copy');
assert.ok(confirmationSource.includes('orderConfirmation.whatsappMessage'), 'confirmation must use the Arabic WhatsApp template');
assert.ok(
  !/console\.(log|error|warn)\([^\n]*accessToken/.test(serverSource),
  'plaintext access codes must never be logged'
);

for (const locale of ['en', 'fr', 'ar']) {
  const source = fs.readFileSync(path.join(packageRoot, `src/i18n/${locale}.ts`), 'utf8');
  const start = source.indexOf('  orderConfirmation: {');
  const endMatch = start >= 0 ? source.slice(start).match(/\r?\n  \},\r?\n\r?\n  contact:/) : null;
  const end = endMatch && endMatch.index !== undefined ? start + endMatch.index : -1;
  assert.ok(start >= 0 && end > start, `${locale} order confirmation copy must exist`);
  const block = source.slice(start, end);
  assert.ok(!block.includes('accessCode'), `${locale} confirmation copy must not mention access codes`);
  assert.ok(!block.includes('estimatedDelivery'), `${locale} confirmation copy must not mention delivery estimates`);
  assert.ok(!/5\s*[–-]\s*7/.test(block), `${locale} confirmation copy must not promise 5-7 days`);
  assert.ok(block.includes('whatsappMessage') && block.includes('{orderId}'), `${locale} confirmation must keep the dynamic Arabic WhatsApp template`);
}

// --- Mock Supabase ----------------------------------------------------------
const productRow = {
  id: 'CCJ-ACCESS-TEST',
  name: 'Access Test Piece',
  description: 'Mock product for order access tests',
  price: 79,
  images: [],
  stock: 10,
  category: 'necklaces',
  material: 'gold',
  color: 'gold',
  inventory_policy: 'tracked',
  variants: []
};

const orders = new Map<string, DbRow>();
orders.set('ORD-LEGACY-NO-TOKEN', {
  id: 'ORD-LEGACY-NO-TOKEN',
  customer_name: 'Legacy Test Buyer',
  customer_phone: '+212600000999',
  customer_email: 'legacy@example.test',
  customer_country: 'Morocco',
  customer_city: 'Rabat',
  customer_street: '1 Legacy Street',
  payment_method: 'cod',
  items: [{ product_id: productRow.id, name: productRow.name, price: 79, quantity: 1, selected_size: '', image: '' }],
  subtotal: 79,
  shipping_cost: 0,
  discount_amount: 0,
  discount_code: '',
  total: 79,
  status: 'pending',
  created_at: '2026-01-01T00:00:00.000Z',
  access_token_hash: null
});

const rpcCalls: Record<string, any>[] = [];
const supabaseRequests: { method: string; pathname: string; query: string }[] = [];
const appRequests: { pathname: string; query: string }[] = [];

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, any> | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
  } catch {
    return null;
  }
}

function eqValue(url: URL, key: string): string | undefined {
  const raw = url.searchParams.get(key);
  return raw?.startsWith('eq.') ? raw.slice(3) : undefined;
}

const mockDb = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  supabaseRequests.push({ method: req.method || '', pathname: url.pathname, query: url.searchParams.toString() });
  const wantsSingle = String(req.headers.accept || '').includes('vnd.pgrst.object+json');

  if (url.pathname === '/rest/v1/products' && req.method === 'GET') {
    return sendJson(res, 200, wantsSingle ? productRow : [productRow]);
  }

  if (url.pathname === '/rest/v1/rpc/create_order_with_stock' && req.method === 'POST') {
    const params = (await readBody(req)) || {};
    rpcCalls.push(params);
    const row: DbRow = {
      id: String(params.p_id),
      customer_name: params.p_customer_name,
      customer_phone: params.p_customer_phone,
      customer_email: params.p_customer_email,
      customer_country: params.p_customer_country,
      customer_city: params.p_customer_city,
      customer_street: params.p_customer_street,
      customer_apartment: params.p_customer_apartment ?? '',
      payment_method: params.p_payment_method,
      order_notes: params.p_order_notes ?? '',
      items: params.p_items,
      subtotal: params.p_subtotal,
      shipping_cost: params.p_shipping_cost,
      discount_amount: params.p_discount_amount,
      discount_code: params.p_discount_code ?? '',
      total: params.p_total,
      idempotency_key: params.p_idempotency_key,
      access_token_hash: params.p_access_token_hash,
      status: String(params.p_status),
      created_at: new Date().toISOString()
    };
    orders.set(row.id, row);
    return sendJson(res, 200, row);
  }

  if (url.pathname === '/rest/v1/orders' && req.method === 'GET') {
    let rows = [...orders.values()];
    const targetId = eqValue(url, 'id');
    const targetKey = eqValue(url, 'idempotency_key');
    if (targetId) rows = rows.filter((row) => row.id === targetId);
    if (targetKey) rows = rows.filter((row) => row.idempotency_key === targetKey);
    return sendJson(res, 200, wantsSingle ? (rows[0] ?? null) : rows);
  }

  if (url.pathname === '/rest/v1/orders' && req.method === 'PATCH') {
    const patch = (await readBody(req)) || {};
    const targetId = eqValue(url, 'id');
    const current = targetId ? orders.get(targetId) : undefined;
    if (!current) return sendJson(res, 200, []);
    const updated: DbRow = { ...current, ...patch, id: current.id };
    orders.set(updated.id, updated);
    return sendJson(res, 200, wantsSingle ? updated : [updated]);
  }

  return sendJson(res, 200, []);
});

await new Promise<void>((resolve, reject) => {
  mockDb.once('error', reject);
  mockDb.listen(0, '127.0.0.1', resolve);
});
const mockAddress = mockDb.address();
if (!mockAddress || typeof mockAddress === 'string') throw new Error('Mock Supabase server failed to start');

process.env.SUPABASE_URL = `http://127.0.0.1:${mockAddress.port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only-service-key';

// Capture server-side logs so the suite can prove no plaintext code or customer
// PII is emitted while creating, replaying, looking up and recovering an order.
const logLines: string[] = [];
const originalConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console)
};
function captureLog(...args: any[]) {
  logLines.push(args.map((value) => String(value)).join(' '));
  originalConsole.log(...args);
}
console.log = captureLog;
console.warn = captureLog;
console.error = captureLog;
function restoreConsole() {
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
}

const { app } = await import('../server.ts');
const appServer = http.createServer(app);
await new Promise<void>((resolve, reject) => {
  appServer.once('error', reject);
  appServer.listen(0, '127.0.0.1', resolve);
});
const appAddress = appServer.address();
if (!appAddress || typeof appAddress === 'string') throw new Error('Test API server failed to start');
const baseUrl = `http://127.0.0.1:${appAddress.port}`;

type ApiResult = { status: number; body: any; cacheControl: string | null; cookie: string | null };

async function api(pathname: string, init: RequestInit = {}, cookie = ''): Promise<ApiResult> {
  const url = new URL(pathname, baseUrl);
  appRequests.push({ pathname: url.pathname, query: url.searchParams.toString() });
  const headers = new Headers(init.headers);
  if (cookie) headers.set('cookie', cookie);
  const response = await fetch(url, { ...init, headers });
  const text = await response.text();
  let body: any = null;
  if (text) {
    try { body = JSON.parse(text); } catch { body = text; }
  }
  return {
    status: response.status,
    body,
    cacheControl: response.headers.get('cache-control'),
    cookie: response.headers.get('set-cookie')
  };
}

const payload = {
  customer_name: 'Access Test Buyer',
  customer_phone: '+212600000123',
  customer_email: 'access.buyer@example.test',
  customer_country: 'Morocco',
  customer_city: 'Rabat',
  customer_street: '1 Access Street',
  payment_method: 'cod',
  order_notes: 'Do not show this note',
  items: [{ product_id: productRow.id, quantity: 1, selected_size: '', image: '' }]
};

try {
  const created = await api('/api/orders', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-Idempotency-Key': 'order-access-test-key-1'
    },
    body: JSON.stringify(payload)
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.cacheControl, 'no-store');
  const accessToken = String(created.body?.accessToken || '');
  assert.match(accessToken, /^[A-Za-z0-9_-]{43}$/);
  const orderId = String(created.body?.id || '');
  assert.match(orderId, /^ORD-/);
  assert.equal(
    rpcCalls[0]?.p_access_token_hash,
    createHash('sha256').update(accessToken).digest('hex'),
    'only the SHA-256 digest may be persisted'
  );

  const replay = await api('/api/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Idempotency-Key': 'order-access-test-key-1' },
    body: JSON.stringify(payload)
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body?.id, orderId);
  assert.equal(replay.body?.accessToken, undefined, 'the code must never be returned twice');
  assert.equal(rpcCalls.length, 1, 'idempotency replay must not create a duplicate order');

  const forbiddenKeys = [
    'customer_name', 'customer_phone', 'customer_email', 'customer_country',
    'customer_city', 'customer_street', 'customer_apartment', 'order_notes',
    'idempotency_key', 'access_token_hash', 'accessToken'
  ];

  const authorized = await api(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: { 'X-Order-Access-Token': accessToken }
  });
  assert.equal(authorized.status, 200, JSON.stringify(authorized.body));
  assert.equal(authorized.cacheControl, 'no-store');
  assert.equal(authorized.body?.id, orderId);
  assert.equal(authorized.body?.status, 'pending');
  assert.equal(authorized.body?.total, 79);
  assert.equal(authorized.body?.items?.[0]?.name, productRow.name);
  for (const key of forbiddenKeys) {
    assert.equal(authorized.body?.[key], undefined, `${key} must never be returned publicly`);
    assert.equal(JSON.stringify(authorized.body).includes(`"${key}"`), false);
  }
  assert.equal(JSON.stringify(authorized.body).includes('Do not show this note'), false);
  assert.equal(JSON.stringify(authorized.body).includes(payload.customer_email), false);

  const bearer = await api(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: { authorization: `Bearer ${accessToken}` }
  });
  assert.equal(bearer.status, 200);
  assert.equal(bearer.body?.id, orderId);

  const wrongToken = await api(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: { 'X-Order-Access-Token': 'A'.repeat(43) }
  });
  assert.equal(wrongToken.status, 404);
  assert.deepEqual(wrongToken.body, { error: 'Order not found' });
  assert.equal(wrongToken.cacheControl, 'no-store');

  const missingToken = await api(`/api/orders/${encodeURIComponent(orderId)}`);
  assert.equal(missingToken.status, 404);
  assert.deepEqual(missingToken.body, { error: 'Order not found' });
  assert.equal(missingToken.cacheControl, 'no-store');

  const unknownOrder = await api('/api/orders/ORD-DOES-NOT-EXIST', {
    headers: { 'X-Order-Access-Token': accessToken }
  });
  assert.equal(unknownOrder.status, 404);
  assert.deepEqual(unknownOrder.body, { error: 'Order not found' });

  const legacyOrder = await api('/api/orders/ORD-LEGACY-NO-TOKEN', {
    headers: { 'X-Order-Access-Token': accessToken }
  });
  assert.equal(legacyOrder.status, 404, 'legacy orders without a code must not be publicly readable');

  const emailQuery = await api(
    `/api/orders/${encodeURIComponent(orderId)}?email=${encodeURIComponent(payload.customer_email)}`
  );
  assert.equal(emailQuery.status, 404, 'an email query parameter is not a credential');

  const ignoredEmailWithToken = await api(
    `/api/orders/${encodeURIComponent(orderId)}?email=wrong@example.test`,
    { headers: { 'X-Order-Access-Token': accessToken } }
  );
  assert.equal(ignoredEmailWithToken.status, 200);
  assert.equal(ignoredEmailWithToken.body?.customer_email, undefined);

  // --- Admin-only access-code recovery -------------------------------------
  const rotationPath = `/api/admin/orders/${encodeURIComponent(orderId)}/access-token/rotate`;
  const beforeRotation = { ...(orders.get(orderId) as DbRow) };
  const orderCountBefore = orders.size;
  const productWritesBefore = supabaseRequests.filter(
    (request) => request.pathname === '/rest/v1/products' && request.method !== 'GET'
  ).length;
  const telegramWritesBefore = supabaseRequests.filter(
    (request) => request.pathname.includes('outbox') || request.pathname.includes('enqueue_telegram')
  ).length;

  const publicRotation = await api(rotationPath, { method: 'POST' });
  assert.equal(publicRotation.status, 401, 'token rotation must require an admin session');
  assert.equal(publicRotation.cacheControl, 'no-store');

  const login = await api('/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'test-admin-password' })
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.match(login.cookie || '', /ccjaouhara_admin_session=/);
  const adminCookie = login.cookie || '';

  const rotated = await api(rotationPath, { method: 'POST' }, adminCookie);
  assert.equal(rotated.status, 200, JSON.stringify(rotated.body));
  assert.equal(rotated.cacheControl, 'no-store');
  assert.equal(rotated.body?.orderId, orderId);
  const rotatedToken = String(rotated.body?.accessToken || '');
  assert.match(rotatedToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(rotatedToken, accessToken, 'rotation must issue a fresh token');
  assert.match(String(rotated.body?.guidance || ''), /verify/i);
  // The plaintext is intentionally returned once to the authenticated admin,
  // but no other customer field may be included in the rotation response.
  const rotationForbiddenKeys = forbiddenKeys.filter((key) => key !== 'accessToken');
  for (const key of rotationForbiddenKeys) {
    assert.equal(rotated.body?.[key], undefined, `${key} must not be returned by rotation`);
  }
  const rotatedJson = JSON.stringify(rotated.body);
  assert.equal(rotatedJson.includes(payload.customer_email), false);
  assert.equal(rotatedJson.includes(payload.customer_phone), false);
  assert.equal(rotatedJson.includes(payload.order_notes), false);

  const afterRotation = orders.get(orderId) as DbRow;
  assert.equal(
    afterRotation.access_token_hash,
    createHash('sha256').update(rotatedToken).digest('hex'),
    'only the new SHA-256 digest may be stored'
  );
  assert.notEqual(
    afterRotation.access_token_hash,
    createHash('sha256').update(accessToken).digest('hex'),
    'the previous digest must be invalidated'
  );
  for (const key of Object.keys(beforeRotation)) {
    if (key === 'access_token_hash') continue;
    assert.deepEqual(afterRotation[key], beforeRotation[key], `${key} must not change during rotation`);
  }
  assert.equal(orders.size, orderCountBefore, 'rotation must not create or delete orders');
  assert.equal(rpcCalls.length, 1, 'rotation must not create another order');
  assert.equal(
    supabaseRequests.filter((request) => request.pathname === '/rest/v1/products' && request.method !== 'GET').length,
    productWritesBefore,
    'rotation must not write products or stock'
  );
  assert.equal(
    supabaseRequests.filter(
      (request) => request.pathname.includes('outbox') || request.pathname.includes('enqueue_telegram')
    ).length,
    telegramWritesBefore,
    'rotation must not touch the Telegram outbox'
  );

  const oldTokenLookup = await api(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: { 'X-Order-Access-Token': accessToken }
  });
  assert.equal(oldTokenLookup.status, 404, 'the previous code must be invalidated');
  const rotatedTokenLookup = await api(`/api/orders/${encodeURIComponent(orderId)}`, {
    headers: { 'X-Order-Access-Token': rotatedToken }
  });
  assert.equal(rotatedTokenLookup.status, 200, 'the new code must work');
  assert.equal(rotatedTokenLookup.body?.id, orderId);

  for (const request of [...supabaseRequests]) {
    assert.ok(!request.query.includes(payload.customer_email), 'customer email must never appear in a URL');
    assert.ok(!request.query.includes(payload.customer_phone), 'customer phone must never appear in a URL');
    assert.ok(!request.query.includes(accessToken), 'access code must never appear in a URL');
    assert.ok(!request.query.includes(rotatedToken), 'recovered code must never appear in a URL');
  }
  for (const request of appRequests) {
    const requestUrl = `${request.pathname}?${request.query}`;
    assert.ok(!requestUrl.includes(payload.customer_email), 'customer email must never appear in an app URL');
    assert.ok(!requestUrl.includes(payload.customer_phone), 'customer phone must never appear in an app URL');
    assert.ok(!requestUrl.includes(accessToken), 'access code must never appear in an app URL');
    assert.ok(!requestUrl.includes(rotatedToken), 'recovered code must never appear in an app URL');
  }

  // Rate limiting is intentionally tested last because the limiter is per
  // endpoint and IP for the life of this process.
  let rateLimited = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const brute = await api(`/api/orders/${encodeURIComponent(orderId)}`, {
      headers: { 'X-Order-Access-Token': 'B'.repeat(43) }
    });
    if (brute.status === 429) {
      assert.deepEqual(brute.body, { error: 'Too many requests. Please try again later.' });
      assert.equal(brute.cacheControl, 'no-store');
      rateLimited = true;
      break;
    }
    assert.equal(brute.status, 404);
  }
  assert.equal(rateLimited, true, 'public lookup must be rate limited');

  const capturedLogs = logLines.join('\n');
  assert.ok(!capturedLogs.includes(accessToken), 'access code must never be logged');
  assert.ok(!capturedLogs.includes(rotatedToken), 'recovered code must never be logged');
  assert.ok(!capturedLogs.includes(payload.customer_email), 'customer email must never be logged');
  assert.ok(!capturedLogs.includes(payload.customer_phone), 'customer phone must never be logged');
  assert.ok(!capturedLogs.includes(payload.order_notes), 'order notes must never be logged');

  restoreConsole();
  originalConsole.log('[order-access] tests passed: header token, constant-time gate, safe DTO, no-store, endpoint-scoped rate limit, admin recovery, replay UX');
} finally {
  restoreConsole();
  await new Promise<void>((resolve) => appServer.close(() => resolve()));
  await new Promise<void>((resolve) => mockDb.close(() => resolve()));
}
