import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Order, ProductVariant } from '../src/types';
import { collectOriginalImageUrls, buildTelegramMessages } from '../src/telegram/orderMessage';
import { enqueueTelegramNotification, processTelegramOutbox, SupabaseLike, TelegramOutboxRow } from '../src/telegram/outbox';
import { readTelegramConfig } from '../src/telegram/client';

// Keep dotenv from reading the repository .env: all config below is test-only.
process.env.DOTENV_CONFIG_PATH = path.join(os.tmpdir(), 'ccjaouhara-telegram-test.env');
process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.ADMIN_PASSWORD = 'test-admin-password';
process.env.ADMIN_SESSION_SECRET = 'test-telegram-session-secret';
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_NOTIFICATION_CHAT_ID;
delete process.env.TELEGRAM_NOTIFICATIONS_ENABLED;
delete process.env.TELEGRAM_API_BASE_URL;
delete process.env.CRON_SECRET;

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAT_ID = '7574424452';

type Row = Record<string, any>;

function syntheticOrder(status: Order['status'] = 'awaiting_availability'): Order {
  return {
    id: 'ORD-TELEGRAM-UNIT',
    customer_name: '<b>Buyer & Co</b>',
    customer_phone: '+212600000000',
    customer_email: 'synthetic@example.test',
    customer_country: 'Morocco 🇲🇦',
    customer_city: 'Rabat',
    customer_street: '1 Test Street <script>alert(1)</script>',
    customer_apartment: 'Apt 4',
    payment_method: 'cod',
    order_notes: 'Leave with <guard>',
    items: [{
      product_id: 'CCJ-TEST',
      name: 'Test <Necklace> & Bracelet',
      price: 79,
      quantity: 2,
      selected_size: '42 cm',
      image: 'https://www.ccjaouhara.com/images/products/test/01-white.webp',
      variant_id: 'var-1',
      variant_sku: 'SKU-1',
      variant_finish: 'Gold',
      variant_color: 'White',
      variant_label: 'Gold / White',
      availability_to_confirm: true
    }],
    subtotal: 158,
    shipping_cost: 0,
    discount_amount: 0,
    discount_code: '',
    total: 158,
    idempotency_key: 'unit-key',
    status,
    created_at: '2026-01-01T00:00:00.000Z'
  };
}

class FakeBuilder {
  private filters: Record<string, unknown> = {};
  private mode: 'select' | 'update' = 'select';
  private patch: Row = {};

  constructor(private db: FakeSupabase, private table: string) {}

  select(): FakeBuilder { return this; }

  update(patch: Row): FakeBuilder {
    this.mode = 'update';
    this.patch = patch;
    return this;
  }

  eq(key: string, value: unknown): FakeBuilder {
    this.filters[key] = value;
    return this;
  }

  maybeSingle(): Promise<{ data: Row | null; error: null }> {
    return Promise.resolve({ data: this.rows()[0] ?? null, error: null });
  }

  then(onFulfilled: any, onRejected?: any): Promise<any> {
    return Promise.resolve(this.execute()).then(onFulfilled, onRejected);
  }

  private store(): Map<string, Row> {
    return this.table === 'orders' ? this.db.orders : this.db.outbox;
  }

  private rows(): Row[] {
    return [...this.store().values()].filter((row) =>
      Object.entries(this.filters).every(([key, value]) => String(row[key]) === String(value))
    );
  }

  private execute(): { data: Row[] | null; error: { message: string } | null } {
    if (this.mode === 'update') {
      if (this.table === 'telegram_order_notifications' && this.db.failOutboxUpdates > 0) {
        this.db.failOutboxUpdates -= 1;
        return { data: null, error: { message: 'simulated outbox outage' } };
      }
      const updated: Row[] = [];
      for (const row of this.rows()) {
        Object.assign(row, this.patch);
        updated.push({ ...row });
      }
      return { data: updated, error: null };
    }
    return { data: this.rows().map((row) => ({ ...row })), error: null };
  }
}

class FakeSupabase implements SupabaseLike {
  orders = new Map<string, Row>();
  outbox = new Map<string, Row>();
  failOutboxUpdates = 0;

  from(table: string): FakeBuilder {
    return new FakeBuilder(this, table);
  }

  async rpc(name: string, params: Record<string, unknown>): Promise<{ data: any; error: null }> {
    if (name === 'enqueue_telegram_notification') {
      const orderId = String(params.p_order_id);
      if (!this.outbox.has(orderId)) {
        this.outbox.set(orderId, {
          order_id: orderId,
          chat_id: String(params.p_chat_id),
          status: 'pending',
          stage: 'text',
          attempts: 0,
          next_attempt_at: new Date().toISOString(),
          lease_until: null,
          order_status_snapshot: String(params.p_order_status_snapshot),
          text_chunks_sent: 0,
          media_batches_sent: 0,
          text_message_ids: [],
          media_message_ids: [],
          image_urls: params.p_image_urls || [],
          created_at: new Date().toISOString()
        });
      }
      return { data: { ...this.outbox.get(orderId) }, error: null };
    }

    if (name === 'reconcile_expired_telegram_notifications') {
      let reconciled = 0;
      for (const row of this.outbox.values()) {
        const lease = row.lease_until ? new Date(String(row.lease_until)).getTime() : null;
        if (row.status !== 'sending' || lease === null || lease >= Date.now()) continue;
        row.status = 'uncertain';
        row.lease_until = null;
        row.next_attempt_at = new Date().toISOString();
        row.last_error_code = 'LEASE_EXPIRED';
        reconciled += 1;
      }
      return { data: reconciled, error: null };
    }

    if (name === 'claim_telegram_notifications') {
      const limit = Number(params.p_limit) || 5;
      const claimed: Row[] = [];
      for (const row of this.outbox.values()) {
        if (claimed.length >= limit) break;
        const claimable = row.status === 'pending'
          || (row.status === 'failed' && new Date(String(row.next_attempt_at)).getTime() <= Date.now());
        if (!claimable) continue;
        row.status = 'sending';
        row.attempts = Number(row.attempts || 0) + 1;
        row.lease_until = new Date(Date.now() + 120_000).toISOString();
        claimed.push({ ...row });
      }
      return { data: claimed, error: null };
    }

    return { data: [], error: null };
  }
}

const unitEnv = {
  NODE_ENV: 'test',
  TELEGRAM_NOTIFICATIONS_ENABLED: 'true',
  TELEGRAM_BOT_TOKEN: 'unit-test-token',
  TELEGRAM_NOTIFICATION_CHAT_ID: CHAT_ID,
  TELEGRAM_API_BASE_URL: 'https://api.telegram.org'
};

try {
  // --- Static guards --------------------------------------------------------
  const migrationPath = path.join(packageRoot, 'supabase/migrations/20261129000000_telegram_order_notifications.sql');
  const migration = fs.readFileSync(migrationPath, 'utf8');
  assert.match(migration, /create table if not exists public\.telegram_order_notifications/);
  assert.match(migration, /order_id\s+text primary key/);
  assert.match(migration, /claim_telegram_notifications/);
  assert.match(migration, /enqueue_telegram_notification/);
  assert.match(migration, /create or replace function public\.reconcile_expired_telegram_notifications/);
  assert.ok(!/or \(n\.status = 'sending'/.test(migration), 'expired sending rows must not be auto-reclaimed');
  assert.match(migration, /NOT APPLIED/);

  const messageSource = fs.readFileSync(path.join(packageRoot, 'src/telegram/orderMessage.ts'), 'utf8');
  assert.ok(!messageSource.includes('order.order_notes'), 'order notes must not be added to Telegram messages');
  const adminSource = fs.readFileSync(path.join(packageRoot, 'src/pages/AdminDashboard.tsx'), 'utf8');
  assert.ok(adminSource.includes('{o.order_notes && ('), 'order notes must remain available in the admin dashboard');

  const privacyCopy: Array<{
    locale: string;
    cod: string;
    access: string;
    status: string;
    law: string;
  }> = [
    {
      locale: 'en',
      cod: 'cash on delivery',
      access: 'access code',
      status: 'personally operated business',
      law: 'Moroccan Law 09-08 requirements'
    },
    {
      locale: 'fr',
      cod: 'à la livraison',
      access: "code d'accès",
      status: 'exploitée personnellement',
      law: 'Exigences restantes au titre de la loi 09-08'
    },
    {
      locale: 'ar',
      cod: 'الدفع عند الاستلام',
      access: 'رمز وصول',
      status: 'يديره شخصياً',
      law: 'المتطلبات المتبقية بموجب القانون 09-08'
    }
  ];
  for (const copy of privacyCopy) {
    const source = fs.readFileSync(path.join(packageRoot, `src/i18n/${copy.locale}.ts`), 'utf8');
    const privacyStart = source.indexOf('  privacy: {');
    assert.ok(privacyStart >= 0, `${copy.locale} Privacy Policy must exist`);
    const privacy = source.slice(privacyStart);
    assert.ok(!/Stripe|stripe/i.test(privacy), `${copy.locale} Privacy Policy must not mention Stripe`);
    assert.ok(!/card|carte|البطاقة/i.test(privacy), `${copy.locale} Privacy Policy must not describe card payments`);
    assert.ok(!/ENNAAMAOUI/i.test(privacy), `${copy.locale} Privacy Policy must not use the wrong controller`);
    assert.ok(!/\bMOHAMED\b/i.test(privacy), `${copy.locale} Privacy Policy must not use the wrong controller`);
    assert.ok(privacy.includes('HAMZA CHRIFI'), `${copy.locale} Privacy Policy must name HAMZA CHRIFI`);
    assert.ok(privacy.includes('help.ccjaouhara@outlook.com'), `${copy.locale} Privacy Policy must show contact email`);
    assert.ok(privacy.includes(copy.status), `${copy.locale} Privacy Policy must describe personal operation`);
    assert.ok(privacy.includes(copy.law), `${copy.locale} Privacy Policy must identify Law 09-08 requirements`);
    assert.ok(/Telegram/i.test(privacy), `${copy.locale} Privacy Policy must describe Telegram notifications`);
    assert.ok(privacy.includes('G-CDFRLYK1W3'), `${copy.locale} Privacy Policy must preserve GA4 disclosure`);
    assert.ok(
      !/tracking number|track your order|suivi de commande|تتبع الطلب|تتبعي طلب/i.test(privacy),
      `${copy.locale} Privacy Policy must not promise self-service tracking`
    );
    assert.ok(
      privacy.toLowerCase().includes(copy.cod.toLowerCase()),
      `${copy.locale} Privacy Policy must describe COD-only checkout`
    );
    assert.ok(
      privacy.toLowerCase().includes(copy.access.toLowerCase()),
      `${copy.locale} Privacy Policy must describe access-code exclusion`
    );
  }
  const privacyPageSource = fs.readFileSync(path.join(packageRoot, 'src/pages/PrivacyPolicy.tsx'), 'utf8');
  assert.ok(privacyPageSource.includes("privacy.sections.controller.title"), 'controller section must be rendered');
  assert.ok(privacyPageSource.includes("privacy.sections.law0908.title"), 'Law 09-08 section must be rendered');

  const serverSource = fs.readFileSync(path.join(packageRoot, 'server.ts'), 'utf8');
  assert.ok(serverSource.includes('let createdNewOrder = false;'), 'server must distinguish genuinely new orders');
  assert.ok(serverSource.includes('if (createdNewOrder) {'), 'enqueue must be gated by new-order state');
  assert.ok(serverSource.includes('createdNewOrder = saved.id === orderId;'), 'RPC replays must not count as new orders');
  assert.ok(serverSource.includes("app.post('/api/telegram/process-outbox'"), 'worker route must exist');
  assert.ok(serverSource.includes('const cronSecret = process.env.CRON_SECRET;'), 'worker must read CRON_SECRET');
  assert.ok(serverSource.includes('Bearer ${cronSecret}'), 'worker must require Bearer CRON_SECRET');
  assert.ok(serverSource.includes("app.post('/api/admin/telegram/requeue/:orderId', requireAdmin"), 'admin requeue must be admin-only');
  assert.ok(!serverSource.includes('VITE_TELEGRAM'), 'Telegram secrets must not be exposed to client bundles');

  const vercelConfig = JSON.parse(fs.readFileSync(path.join(packageRoot, 'vercel.json'), 'utf8'));
  assert.ok(Object.prototype.hasOwnProperty.call(vercelConfig, 'schedules'), 'Vercel Schedules must be configured');
  assert.equal(
    vercelConfig.schedules?.['telegram-order-notifications']?.schedule,
    '*/15 * * * *',
    'schedule must use the documented five-field cron expression'
  );
  assert.equal(
    vercelConfig.schedules?.['telegram-order-notifications']?.path,
    '/api/telegram/process-outbox',
    'schedule must target the Telegram worker path'
  );
  assert.equal(
    vercelConfig.schedules?.['telegram-order-notifications']?.requestMethod,
    'POST',
    'schedule must use POST'
  );
  assert.ok(!Object.prototype.hasOwnProperty.call(vercelConfig, 'crons'), 'legacy crons must remain unconfigured');
  assert.ok(Array.isArray(vercelConfig.rewrites), 'existing rewrites must be preserved');
  assert.ok(vercelConfig.functions?.['api/**/*.ts'], 'existing function configuration must be preserved');

  const envExample = fs.readFileSync(path.join(packageRoot, '.env.example'), 'utf8');
  for (const name of [
    'TELEGRAM_NOTIFICATIONS_ENABLED',
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_NOTIFICATION_CHAT_ID',
    'TELEGRAM_API_BASE_URL',
    'CRON_SECRET'
  ]) {
    assert.ok(envExample.includes(name), `${name} must be documented`);
  }
  assert.ok(!/TELEGRAM_BOT_TOKEN="[^"]+"/.test(envExample), 'no token value may be stored in .env.example');

  // --- Config + message builder --------------------------------------------
  assert.equal(readTelegramConfig({}).enabled, false, 'Telegram notifications must be disabled by default');
  const config = readTelegramConfig(unitEnv);
  assert.equal(config.enabled, true);
  assert.equal(config.chatId, CHAT_ID);

  for (const badBase of [
    'https://evil.example',
    'http://api.telegram.org',
    'https://api.telegram.org:8443',
    'https://api.telegram.org/custom'
  ]) {
    let rejected: unknown;
    try {
      readTelegramConfig({ ...unitEnv, NODE_ENV: 'production', TELEGRAM_API_BASE_URL: badBase });
    } catch (err) {
      rejected = err;
    }
    assert.ok(rejected instanceof Error, `${badBase} must be rejected in production`);
    assert.match(rejected.message, /api\.telegram\.org/);
    assert.ok(!rejected.message.includes('unit-test-token'), 'errors must not expose the token');
  }
  assert.equal(readTelegramConfig({ ...unitEnv, NODE_ENV: 'production' }).enabled, true);
  assert.equal(
    readTelegramConfig({ ...unitEnv, TELEGRAM_API_BASE_URL: 'http://127.0.0.1:9999' }).apiBase,
    'http://127.0.0.1:9999',
    'localhost mock base is allowed only in test mode'
  );

  const order = syntheticOrder();
  const productWithVariants: { product: any; variant?: ProductVariant }[] = [{
    product: { images: ['/images/products/test/01-white.webp'] } as any,
    variant: {
      id: 'var-1',
      finish: 'Gold',
      color: 'White',
      images: ['/images/products/test/02-luxury.webp', 'https://evil.example/not-ccjaouhara.webp']
    }
  }];
  const imageUrls = collectOriginalImageUrls(productWithVariants);
  assert.deepEqual(imageUrls, [
    'https://www.ccjaouhara.com/images/products/test/02-luxury.webp',
    'https://www.ccjaouhara.com/images/products/test/01-white.webp'
  ]);

  const plan = buildTelegramMessages(order, imageUrls);
  assert.ok(plan.textChunks.length >= 1);
  assert.ok(plan.textChunks.every((chunk) => chunk.length <= 4096));
  const messageText = plan.textChunks.join('\n');
  assert.match(messageText, /&lt;b&gt;Buyer &amp; Co&lt;\/b&gt;/, 'user HTML must be escaped');
  assert.ok(messageText.includes('awaiting_availability'), 'initial status must be included');
  assert.ok(messageText.includes('158.00 MAD'), 'total must be in MAD');
  assert.ok(messageText.includes('/images/products/test/02-luxury.webp'));
  assert.ok(!messageText.includes('evil.example'), 'external image URLs must be rejected');
  assert.ok(!messageText.includes('Leave with'), 'customer order notes must not be sent to Telegram');
  assert.ok(!messageText.includes('&lt;guard&gt;'), 'escaped order notes must not be sent to Telegram');
  assert.ok(!messageText.includes('Notes:'), 'no notes field may appear in a Telegram notification');
  assert.ok(!messageText.includes('synthetic@example.test'), 'customer email must not be sent to Telegram');
  assert.equal(plan.mediaBatches.length, 1);

  // --- Mocked Supabase + Telegram worker -----------------------------------
  const db = new FakeSupabase();
  db.orders.set(order.id, { ...order });
  const calls: { method: string; url: string; body: any }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url);
    const method = target.split('/').pop() || '';
    calls.push({ method, url: target, body: JSON.parse(String(init?.body || '{}')) });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { message_id: 1000 + calls.length } })
    } as unknown as Response;
  }) as unknown as typeof fetch;

  const firstEnqueue = await enqueueTelegramNotification({ order, imageUrls, supabase: db, env: unitEnv });
  const duplicateEnqueue = await enqueueTelegramNotification({ order, imageUrls, supabase: db, env: unitEnv });
  assert.deepEqual(firstEnqueue, { status: 'queued', orderId: order.id });
  assert.deepEqual(duplicateEnqueue, { status: 'queued', orderId: order.id });
  assert.equal(db.outbox.size, 1, 'duplicate enqueue must not create a second outbox row');

  const processed = await processTelegramOutbox({ supabase: db, env: unitEnv, fetchImpl, clock: () => new Date() });
  assert.deepEqual(processed, { disabled: false, claimed: 1, sent: 1, failed: 0, permanent: 0, uncertain: 0 });
  assert.equal(calls.filter((call) => call.method === 'sendMessage').length, 1);
  assert.equal(calls.filter((call) => call.method === 'sendMediaGroup').length, 1);
  assert.equal(calls.filter((call) => call.method === 'sendPhoto').length, 0);
  assert.equal(db.outbox.get(order.id)?.status, 'sent');
  assert.equal(db.outbox.get(order.id)?.text_chunks_sent, 1);
  assert.equal(db.outbox.get(order.id)?.media_batches_sent, 1);
  assert.ok(calls.every((call) => !call.url.includes(order.customer_name) && !call.url.includes(order.customer_phone)));
  assert.equal(calls[0]?.body.chat_id, CHAT_ID, 'recipient must come only from server config');

  // Ambiguous timeout must never be auto-retried.
  const uncertainDb = new FakeSupabase();
  uncertainDb.orders.set(order.id, { ...order });
  await enqueueTelegramNotification({ order, imageUrls, supabase: uncertainDb, env: unitEnv });
  const ambiguousFetch = (async () => { throw new Error('socket closed'); }) as unknown as typeof fetch;
  const ambiguous = await processTelegramOutbox({ supabase: uncertainDb, env: unitEnv, fetchImpl: ambiguousFetch });
  assert.equal(ambiguous.uncertain, 1);
  assert.equal(uncertainDb.outbox.get(order.id)?.status, 'uncertain');
  const afterUncertain = await processTelegramOutbox({ supabase: uncertainDb, env: unitEnv, fetchImpl });
  assert.equal(afterUncertain.claimed, 0, 'uncertain rows must require manual reconciliation');

  // Expired sending leases must become uncertain, never automatically resent.
  const expiredDb = new FakeSupabase();
  expiredDb.orders.set(order.id, { ...order });
  await enqueueTelegramNotification({ order, imageUrls, supabase: expiredDb, env: unitEnv });
  const expiredRow = expiredDb.outbox.get(order.id);
  assert.ok(expiredRow);
  expiredRow!.status = 'sending';
  expiredRow!.lease_until = new Date(Date.now() - 1000).toISOString();
  let expiredSends = 0;
  const noSendFetch = (async () => {
    expiredSends += 1;
    throw new Error('expired sending rows must not be sent automatically');
  }) as unknown as typeof fetch;
  const expiredResult = await processTelegramOutbox({ supabase: expiredDb, env: unitEnv, fetchImpl: noSendFetch });
  assert.equal(expiredResult.claimed, 0);
  assert.equal(expiredRow!.status, 'uncertain');
  assert.equal(expiredRow!.last_error_code, 'LEASE_EXPIRED');
  assert.equal(expiredSends, 0);

  // A send accepted by Telegram followed by failed progress persistence is
  // ambiguous and must not be retried automatically.
  const progressDb = new FakeSupabase();
  progressDb.orders.set(order.id, { ...order });
  await enqueueTelegramNotification({ order, imageUrls, supabase: progressDb, env: unitEnv });
  progressDb.failOutboxUpdates = 1;
  const progressCalls: string[] = [];
  const progressFetch = (async (url: string | URL | Request) => {
    progressCalls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { message_id: 7000 } })
    } as unknown as Response;
  }) as unknown as typeof fetch;
  const progressResult = await processTelegramOutbox({ supabase: progressDb, env: unitEnv, fetchImpl: progressFetch });
  assert.equal(progressResult.uncertain, 1);
  assert.equal(progressCalls.length, 1, 'progress failure must not trigger a resend');
  assert.equal(progressDb.outbox.get(order.id)?.status, 'uncertain');
  assert.equal(progressDb.outbox.get(order.id)?.last_error_code, 'DELIVERY_OUTCOME_UNKNOWN');
  const afterProgressFailure = await processTelegramOutbox({ supabase: progressDb, env: unitEnv, fetchImpl: progressFetch });
  assert.equal(afterProgressFailure.claimed, 0);
  assert.equal(progressCalls.length, 1);

  // Failures known to occur before delivery keep normal bounded retries.
  const retryDb = new FakeSupabase();
  retryDb.orders.set(order.id, { ...order });
  await enqueueTelegramNotification({ order, imageUrls, supabase: retryDb, env: unitEnv });
  let retryCalls = 0;
  const rateLimitedFetch = (async () => {
    retryCalls += 1;
    return {
      ok: false,
      status: 429,
      json: async () => ({ ok: false, error_code: 429, parameters: { retry_after: 1 } })
    } as unknown as Response;
  }) as unknown as typeof fetch;
  const retryResult = await processTelegramOutbox({ supabase: retryDb, env: unitEnv, fetchImpl: rateLimitedFetch });
  assert.equal(retryResult.failed, 1);
  assert.equal(retryDb.outbox.get(order.id)?.status, 'failed');
  assert.equal(retryCalls, 1);
  assert.ok(new Date(String(retryDb.outbox.get(order.id)?.next_attempt_at)).getTime() > Date.now());
  const beforeRetryWindow = await processTelegramOutbox({ supabase: retryDb, env: unitEnv, fetchImpl: rateLimitedFetch });
  assert.equal(beforeRetryWindow.claimed, 0, 'pre-delivery failure must respect retry window');

  // --- HTTP integration with mocked Supabase and Telegram APIs -------------
  const productRow = {
    id: 'CCJ-TELEGRAM-TEST',
    name: 'Test Necklace',
    description: 'Synthetic product for Telegram notification tests',
    price: 79,
    images: ['/images/products/test/01-white.webp'],
    stock: 10,
    category: 'necklaces',
    material: 'gold',
    color: 'gold',
    inventory_policy: 'tracked',
    variants: []
  };

  const httpOrders = new Map<string, Row>();
  const httpOutbox = new Map<string, Row>();
  const supabaseRequests: { method: string; pathname: string; query: string }[] = [];
  let createCalls = 0;
  let enqueueCalls = 0;
  const telegramCalls: { method: string; pathname: string; body: any }[] = [];

  function sendJson(res: http.ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  async function readBody(req: http.IncomingMessage): Promise<Row | null> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    if (!chunks.length) return null;
    try { return JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Row; } catch { return null; }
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
      createCalls += 1;
      const params = (await readBody(req)) || {};
      const row: Row = {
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
        status: params.p_status,
        created_at: new Date().toISOString()
      };
      httpOrders.set(row.id, row);
      return sendJson(res, 200, row);
    }

    if (url.pathname === '/rest/v1/orders' && req.method === 'GET') {
      let rows = [...httpOrders.values()];
      const targetId = eqValue(url, 'id');
      const targetKey = eqValue(url, 'idempotency_key');
      if (targetId) rows = rows.filter((row) => row.id === targetId);
      if (targetKey) rows = rows.filter((row) => row.idempotency_key === targetKey);
      return sendJson(res, 200, wantsSingle ? (rows[0] ?? null) : rows);
    }

    if (url.pathname === '/rest/v1/rpc/enqueue_telegram_notification' && req.method === 'POST') {
      enqueueCalls += 1;
      const params = (await readBody(req)) || {};
      const orderId = String(params.p_order_id);
      if (!httpOutbox.has(orderId)) {
        httpOutbox.set(orderId, {
          order_id: orderId,
          chat_id: String(params.p_chat_id),
          status: 'pending',
          stage: 'text',
          attempts: 0,
          next_attempt_at: new Date().toISOString(),
          lease_until: null,
          order_status_snapshot: String(params.p_order_status_snapshot),
          text_chunks_sent: 0,
          media_batches_sent: 0,
          text_message_ids: [],
          media_message_ids: [],
          image_urls: params.p_image_urls || [],
          created_at: new Date().toISOString()
        });
      }
      return sendJson(res, 200, { ...httpOutbox.get(orderId) });
    }

    if (url.pathname === '/rest/v1/rpc/reconcile_expired_telegram_notifications' && req.method === 'POST') {
      let reconciled = 0;
      for (const row of httpOutbox.values()) {
        const lease = row.lease_until ? new Date(String(row.lease_until)).getTime() : null;
        if (row.status !== 'sending' || lease === null || lease >= Date.now()) continue;
        row.status = 'uncertain';
        row.lease_until = null;
        row.last_error_code = 'LEASE_EXPIRED';
        reconciled += 1;
      }
      return sendJson(res, 200, reconciled);
    }

    if (url.pathname === '/rest/v1/rpc/claim_telegram_notifications' && req.method === 'POST') {
      const claimed: Row[] = [];
      for (const row of httpOutbox.values()) {
        if (row.status !== 'pending') continue;
        row.status = 'sending';
        row.attempts = Number(row.attempts || 0) + 1;
        row.lease_until = new Date(Date.now() + 120_000).toISOString();
        claimed.push({ ...row });
      }
      return sendJson(res, 200, claimed);
    }

    if (url.pathname === '/rest/v1/telegram_order_notifications' && req.method === 'PATCH') {
      const targetId = eqValue(url, 'order_id');
      const patch = (await readBody(req)) || {};
      const updated: Row[] = [];
      for (const row of httpOutbox.values()) {
        if (targetId && row.order_id !== targetId) continue;
        Object.assign(row, patch);
        updated.push({ ...row });
      }
      return sendJson(res, 200, updated);
    }

    return sendJson(res, 200, []);
  });

  const mockTelegram = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const method = url.pathname.split('/').pop() || '';
    const body = (await readBody(req)) || {};
    telegramCalls.push({ method, pathname: url.pathname, body });
    const result = method === 'sendMediaGroup'
      ? [{ message_id: 2000 + telegramCalls.length }]
      : { message_id: 2000 + telegramCalls.length };
    return sendJson(res, 200, { ok: true, result });
  });

  await Promise.all([
    new Promise<void>((resolve, reject) => { mockDb.once('error', reject); mockDb.listen(0, '127.0.0.1', resolve); }),
    new Promise<void>((resolve, reject) => { mockTelegram.once('error', reject); mockTelegram.listen(0, '127.0.0.1', resolve); })
  ]);
  const dbAddress = mockDb.address();
  const telegramAddress = mockTelegram.address();
  if (!dbAddress || typeof dbAddress === 'string' || !telegramAddress || typeof telegramAddress === 'string') {
    throw new Error('Mock servers failed to start');
  }

  process.env.SUPABASE_URL = `http://127.0.0.1:${dbAddress.port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only-service-key';
  process.env.TELEGRAM_NOTIFICATIONS_ENABLED = 'true';
  process.env.TELEGRAM_BOT_TOKEN = 'unit-integration-token';
  process.env.TELEGRAM_NOTIFICATION_CHAT_ID = CHAT_ID;
  process.env.TELEGRAM_API_BASE_URL = `http://127.0.0.1:${telegramAddress.port}`;
  process.env.CRON_SECRET = 'unit-cron-secret';

  const { app } = await import('../server.ts');
  const appServer = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    appServer.once('error', reject);
    appServer.listen(0, '127.0.0.1', resolve);
  });
  const appAddress = appServer.address();
  if (!appAddress || typeof appAddress === 'string') throw new Error('Test API server failed to start');
  const baseUrl = `http://127.0.0.1:${appAddress.port}`;

  async function api(pathname: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
    const response = await fetch(`${baseUrl}${pathname}`, init);
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const payload = {
    customer_name: 'Synthetic Buyer',
    customer_phone: '+212600000123',
    customer_email: 'synthetic.buyer@example.test',
    customer_country: 'Morocco',
    customer_city: 'Rabat',
    customer_street: '1 Synthetic Street',
    customer_apartment: '',
    payment_method: 'cod',
    order_notes: 'Integration note must stay internal',
    items: [{ product_id: productRow.id, quantity: 1, selected_size: '', variant_id: '' }]
  };
  const headers = { 'content-type': 'application/json', 'X-Idempotency-Key': 'telegram-integration-key-1' };

  const created = await api('/api/orders', { method: 'POST', headers, body: JSON.stringify(payload) });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const accessToken = String(created.body?.accessToken || '');
  assert.match(accessToken, /^[A-Za-z0-9_-]{43}$/);
  const replay = await api('/api/orders', { method: 'POST', headers, body: JSON.stringify(payload) });
  assert.equal(replay.status, 200);
  assert.equal(replay.body?.id, created.body?.id);
  assert.equal(replay.body?.accessToken, undefined, 'replay must not expose the access code again');
  assert.equal(createCalls, 1, 'duplicate request must not create a second order');
  assert.equal(enqueueCalls, 1, 'duplicate request must not enqueue a second notification');
  assert.equal(telegramCalls.length, 0, 'order creation must not send Telegram messages synchronously');
  assert.equal(httpOutbox.size, 1);
  assert.equal([...httpOutbox.values()][0]?.order_status_snapshot, 'pending');

  const unauthorized = await api('/api/telegram/process-outbox', { method: 'POST' });
  assert.equal(unauthorized.status, 401);
  const worker = await api('/api/telegram/process-outbox', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }
  });
  assert.equal(worker.status, 200, JSON.stringify(worker.body));
  assert.equal(worker.body?.sent, 1);
  assert.equal(telegramCalls.filter((call) => call.method === 'sendMessage').length, 1);
  assert.equal(telegramCalls.filter((call) => call.method === 'sendPhoto').length, 1);
  assert.equal([...httpOutbox.values()][0]?.status, 'sent');

  for (const request of supabaseRequests) {
    assert.ok(!request.query.includes('Synthetic Buyer'), 'customer name must never appear in a URL');
    assert.ok(!request.query.includes('synthetic.buyer@example.test'), 'customer email must never appear in a URL');
    assert.ok(!request.query.includes('+212600000123'), 'customer phone must never appear in a URL');
    assert.ok(!request.query.includes(accessToken), 'access code must never appear in a URL');
  }
  for (const call of telegramCalls) {
    const body = JSON.stringify(call.body);
    assert.ok(!call.pathname.includes('Synthetic Buyer'));
    assert.ok(!call.pathname.includes('+212600000123'));
    assert.ok(!body.includes(accessToken), 'access code must never be sent to Telegram');
    assert.ok(!body.includes('Integration note must stay internal'), 'order notes must not be sent to Telegram');
    assert.ok(!body.includes(payload.customer_email), 'customer email must not be sent to Telegram');
    assert.equal(call.body.chat_id, CHAT_ID);
  }

  await new Promise<void>((resolve) => appServer.close(() => resolve()));
  await new Promise<void>((resolve) => mockDb.close(() => resolve()));
  await new Promise<void>((resolve) => mockTelegram.close(() => resolve()));

  console.log('[telegram] tests passed: new-order only, minimal COD message, no notes/email, original images, idempotent outbox, mocked worker, COD-only privacy copy');
} finally {
  // Best-effort cleanup for early failures.
  assert.ok(true);
}
