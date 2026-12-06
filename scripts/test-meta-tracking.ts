import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Focused Meta Pixel + Conversions API test suite.
// No live Meta call is made: the network layer is mocked. Static assertions
// guard consent gating, event shapes, secret isolation and order safety.

process.env.NODE_ENV = 'test';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(packageRoot, relativePath), 'utf8');

// ---------------------------------------------------------------------------
// Browser environment mocks (enough for consent persistence + activation)
// ---------------------------------------------------------------------------
const storage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
  setItem: (key: string, value: string) => {
    storage.set(key, value);
  },
  removeItem: (key: string) => {
    storage.delete(key);
  },
  clear: () => storage.clear(),
};

(globalThis as any).document = {
  cookie: '',
  getElementById: () => null,
  createElement: () => ({ id: '', async: false, src: '', remove() {} }),
  head: { appendChild() {} },
};

(globalThis as any).window = {
  location: { hostname: 'localhost', pathname: '/' },
  dataLayer: [],
  gtag: () => {},
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

if (typeof (globalThis as any).CustomEvent === 'undefined') {
  (globalThis as any).CustomEvent = class CustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  };
}

const { CONSENT_STORAGE_KEY } = await import('../src/config/analytics');
const {
  hasAnalyticsConsent,
  hasMarketingConsent,
  readConsentChoice,
  saveConsentChoice,
} = await import('../src/analytics/consent');
const {
  buildOrderPlacedEvent,
  normalizeEmail,
  normalizePhone,
  readMetaCapiConfig,
  sanitizeAttributionCookie,
  sendMetaEvent,
  sha256,
} = await import('../src/meta/capi');
import type { Order } from '../src/types';

// ---------------------------------------------------------------------------
// Static assertions: browser pixel
// ---------------------------------------------------------------------------
const metaPixelSource = read('src/analytics/metaPixel.ts');
const routeTrackingSource = read('src/analytics/useRouteTracking.ts');
const orderSubmissionSource = read('src/utils/orderSubmission.ts');
const serverSource = read('server.ts');
const analyticsConfigSource = read('src/config/analytics.ts');
const envExample = read('.env.example');
const indexHtml = read('index.html');

assert.ok(metaPixelSource.includes('connect.facebook.net/en_US/fbevents.js'), 'pixel base code must load Meta fbevents');
assert.ok(metaPixelSource.includes('META_SCRIPT_ID'), 'pixel must use a fixed script id to avoid duplicates');
assert.ok(metaPixelSource.includes("'/admin'") || metaPixelSource.includes('startsWith(\'/admin\')'), 'pixel must exclude admin paths');
assert.ok(metaPixelSource.includes("'trackCustom'"), 'OrderPlaced must use the custom-event track API');
assert.ok(metaPixelSource.includes('META_EVENTS.orderPlaced'), 'pixel must emit the OrderPlaced event constant');
assert.ok(analyticsConfigSource.includes("orderPlaced: 'OrderPlaced'"), 'OrderPlaced must be a custom Meta event name');
assert.ok(metaPixelSource.includes('orderplaced:'), 'browser event id must be deterministic orderplaced:{id}');
assert.ok(!/['"]Purchase['"]/.test(metaPixelSource), 'Purchase must not be implemented in this MVP');
assert.ok(!metaPixelSource.includes('META_ACCESS_TOKEN'), 'access token must never reach browser code');
assert.ok(!metaPixelSource.includes('notes'), 'order notes must never enter pixel payloads');

assert.ok(routeTrackingSource.includes('trackMetaPageView'), 'SPA route tracking must emit Meta PageView');
assert.ok(routeTrackingSource.includes('marketing'), 'route tracking must react to marketing consent');
assert.ok(metaPixelSource.includes('order-confirmation'), 'Meta tracking must skip order confirmation URLs');
assert.ok(metaPixelSource.includes('SENSITIVE_QUERY_KEYS'), 'Meta tracking must skip sensitive query params');
assert.ok(metaPixelSource.includes('document.referrer'), 'Meta tracking must guard the automatic referrer');

assert.ok(orderSubmissionSource.includes('const marketingConsent = hasMarketingConsent()'), 'order body must derive explicit marketing consent');
assert.ok(orderSubmissionSource.includes('marketing_consent: marketingConsent'), 'order body must carry explicit marketing consent');
assert.ok(orderSubmissionSource.includes("marketingConsent ? readCookie('_fbp')"), 'fbp must only be forwarded with marketing consent');
assert.ok(orderSubmissionSource.includes("marketingConsent ? readCookie('_fbc')"), 'fbc must only be forwarded with marketing consent');
assert.ok(!/new URL|searchParams|encodeURIComponent/.test(orderSubmissionSource), 'customer data must never enter a URL');

assert.ok(analyticsConfigSource.includes('VITE_META_PIXEL_ENABLED'), 'pixel enable flag must be env-driven');
assert.ok(analyticsConfigSource.includes('VITE_META_PIXEL_ID'), 'pixel id must be env-driven');
assert.ok(analyticsConfigSource.includes('META_PIXEL_ENABLED'), 'pixel must default to disabled unless enabled');

assert.ok(!/connect\.facebook\.net|fbq\(|fbevents\.js/.test(indexHtml), 'index.html must not load a second pixel directly');

// Exactly one base-code loader, guarded at module level and by script id.
assert.equal((metaPixelSource.match(/fbevents\.js/g) || []).length, 1, 'exactly one pixel base-code loader');
assert.ok(metaPixelSource.includes('let initRequested = false'), 'module-level single-init guard must exist');
assert.ok(
  /function ensurePixel\(\): boolean \{\s*if \(!isMetaTrackingAllowed\(\)\) return false;/.test(metaPixelSource),
  'pixel initialization must be consent gated'
);
assert.ok(
  /function send\([\s\S]{0,500}if \(!ensurePixel\(\)\) return;/.test(metaPixelSource),
  'every pixel event must be consent gated'
);
assert.ok(metaPixelSource.includes("startsWith('/admin')"), 'pixel must exclude admin routes');
assert.ok(metaPixelSource.includes("'consent', 'grant'"), 'pixel must use Meta consent API to grant');
assert.ok(metaPixelSource.includes("'consent', 'revoke'"), 'pixel withdrawal must revoke Meta consent');
assert.ok(metaPixelSource.includes("'autoConfig'"), 'pixel must disable automatic event capture');

// Event call sites: ViewContent, AddToCart, InitiateCheckout, OrderPlaced.
const appSource = read('src/App.tsx');
const cartSource = read('src/pages/Cart.tsx');
const productSource = read('src/pages/ProductDetail.tsx');

assert.ok(productSource.includes('trackMetaViewContent('), 'product page must emit ViewContent');
assert.ok(appSource.includes('trackMetaAddToCart('), 'add-to-cart must emit AddToCart');
assert.ok(cartSource.includes('trackMetaInitiateCheckout('), 'cart must emit InitiateCheckout');
assert.ok(productSource.includes('trackMetaInitiateCheckout('), 'direct-buy must emit InitiateCheckout');
assert.ok(cartSource.includes('trackMetaOrderPlaced('), 'cart success must emit OrderPlaced');
assert.ok(productSource.includes('trackMetaOrderPlaced('), 'direct-buy success must emit OrderPlaced');
assert.ok(
  /result\.createdNewOrder\)\s*\{[\s\S]{0,700}trackMetaOrderPlaced/.test(cartSource),
  'cart OrderPlaced must fire only for a newly persisted order'
);
assert.ok(
  /result\.createdNewOrder\)\s*\{[\s\S]{0,700}trackMetaOrderPlaced/.test(productSource),
  'direct-buy OrderPlaced must fire only for a newly persisted order'
);
assert.ok(
  cartSource.includes('value: result.total') && cartSource.includes('result.items.map'),
  'cart OrderPlaced must use server-authoritative totals and items'
);
assert.ok(
  productSource.includes('value: result.total') && productSource.includes('result.items.map'),
  'direct-buy OrderPlaced must use server-authoritative totals and items'
);
assert.ok(
  cartSource.includes('status: result.status') && productSource.includes('status: result.status'),
  'OrderPlaced must pass the server status so awaiting_availability orders are still tracked'
);
assert.ok(
  !/META_EVENTS\.purchase|['"]Purchase['"]/.test(metaPixelSource),
  'Purchase must not be implemented in this MVP'
);

// ---------------------------------------------------------------------------
// Static assertions: server CAPI
// ---------------------------------------------------------------------------
const capiSource = read('src/meta/capi.ts');
assert.ok(serverSource.includes("from './src/meta/capi'"), 'server must import the CAPI module');
assert.ok(/marketing_consent === true/.test(serverSource), 'CAPI must require explicit marketing consent');
assert.ok(/if \(createdNewOrder\)[\s\S]{0,4000}await sendMetaEvent\(/.test(serverSource), 'CAPI must run only for a new persisted order');
assert.ok(serverSource.includes('timeoutMs: 2500'), 'CAPI must use a bounded timeout');
assert.ok(capiSource.includes('event_name: \'OrderPlaced\''), 'CAPI event name must be OrderPlaced');
assert.ok(capiSource.includes('orderplaced:${order.id}'), 'CAPI event id must match the browser deterministic id');
assert.ok(capiSource.includes('createHash'), 'matching fields must be hashed');
assert.ok(!/console\.log/.test(capiSource), 'CAPI must not log payloads or tokens');
assert.ok(!capiSource.includes('order_notes') && !capiSource.includes('customer_street'), 'CAPI must not transmit notes or street');

// Environment contract
for (const key of [
  'VITE_META_PIXEL_ID',
  'VITE_META_PIXEL_ENABLED',
  'META_PIXEL_ID',
  'META_ACCESS_TOKEN',
  'META_CAPI_ENABLED',
  'META_GRAPH_API_VERSION',
  'META_TEST_EVENT_CODE',
]) {
  assert.ok(envExample.includes(`${key}=`), `.env.example must document ${key}`);
}
assert.ok(/VITE_META_PIXEL_ENABLED="false"/.test(envExample), 'pixel must ship disabled by default');
assert.ok(/META_CAPI_ENABLED="false"/.test(envExample), 'CAPI must ship disabled by default');

// No server secret anywhere in browser-bundled source (src/meta is server-only).
function listSourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}
const serverMetaDir = path.join(packageRoot, 'src', 'meta');
for (const file of listSourceFiles(path.join(packageRoot, 'src'))) {
  if (file.startsWith(serverMetaDir)) continue;
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!source.includes('META_ACCESS_TOKEN'), `access token leaked into ${path.relative(packageRoot, file)}`);
  assert.ok(!source.includes('VITE_META_ACCESS_TOKEN'), `token must never be VITE-prefixed (${path.relative(packageRoot, file)})`);
}

// ---------------------------------------------------------------------------
// Consent: default, migration, accept, reject and withdrawal
// ---------------------------------------------------------------------------
storage.clear();
assert.equal(readConsentChoice(), null, 'no stored choice means no consent');
assert.equal(hasAnalyticsConsent(), false);
assert.equal(hasMarketingConsent(), false);

// Legacy record without a marketing field must migrate to marketing=false.
storage.set(CONSENT_STORAGE_KEY, JSON.stringify({ analytics: true, updatedAt: '2026-01-01T00:00:00.000Z' }));
const migrated = readConsentChoice();
assert.ok(migrated, 'legacy record must still be readable');
assert.equal(migrated!.analytics, true, 'legacy analytics consent is preserved');
assert.equal(migrated!.marketing, false, 'legacy consent must not grant marketing');

// Analytics-only acceptance must not enable marketing.
saveConsentChoice(true, false);
assert.equal(hasAnalyticsConsent(), true);
assert.equal(hasMarketingConsent(), false, 'analytics consent must not auto-enable marketing');

// Accept all.
saveConsentChoice(true, true);
assert.equal(hasAnalyticsConsent(), true);
assert.equal(hasMarketingConsent(), true);

// Withdraw marketing only.
saveConsentChoice(true, false);
assert.equal(hasAnalyticsConsent(), true);
assert.equal(hasMarketingConsent(), false, 'marketing withdrawal must persist');

// Reject all.
saveConsentChoice(false, false);
assert.equal(hasAnalyticsConsent(), false);
assert.equal(hasMarketingConsent(), false);

// ---------------------------------------------------------------------------
// CAPI config gating
// ---------------------------------------------------------------------------
const validEnv = {
  META_CAPI_ENABLED: 'true',
  META_PIXEL_ID: '1099533309801711',
  META_ACCESS_TOKEN: 'test-token-value',
  META_GRAPH_API_VERSION: 'v23.0',
  META_TEST_EVENT_CODE: '',
};
const enabled = readMetaCapiConfig(validEnv);
assert.equal(enabled.enabled, true);
assert.equal(enabled.pixelId, '1099533309801711');
assert.equal(enabled.graphVersion, 'v23.0');

assert.equal(readMetaCapiConfig({ ...validEnv, META_CAPI_ENABLED: 'false' }).enabled, false, 'CAPI must be off by default');
assert.equal(readMetaCapiConfig({ ...validEnv, META_ACCESS_TOKEN: '' }).enabled, false, 'missing token must disable CAPI');
assert.equal(readMetaCapiConfig({ ...validEnv, META_PIXEL_ID: 'bad' }).enabled, false, 'invalid pixel id must disable CAPI');
assert.equal(readMetaCapiConfig({ ...validEnv, META_GRAPH_API_VERSION: '23' }).enabled, false, 'invalid graph version must disable CAPI');
assert.equal(readMetaCapiConfig({ ...validEnv, META_PIXEL_ID: '', VITE_META_PIXEL_ID: '1099533309801711' }).enabled, true, 'VITE pixel id may be used as fallback');

// ---------------------------------------------------------------------------
// Attribution sanitization
// ---------------------------------------------------------------------------
assert.equal(sanitizeAttributionCookie('fb.1.1700000000000.abc123'), 'fb.1.1700000000000.abc123');
assert.equal(sanitizeAttributionCookie('fb.1.1700000000000.abc-123_XY'), 'fb.1.1700000000000.abc-123_XY');
assert.equal(sanitizeAttributionCookie('javascript:alert(1)'), '');
assert.equal(sanitizeAttributionCookie('fb.1.1.1'), '', 'short timestamp must be rejected');
assert.equal(sanitizeAttributionCookie(''), '');

// ---------------------------------------------------------------------------
// OrderPlaced event shape and hashing
// ---------------------------------------------------------------------------
const fakeOrder: Order = {
  id: 'order_123',
  customer_name: 'Sensitive Name',
  customer_phone: '+212 600-000-000',
  customer_email: 'Buyer@Example.COM',
  customer_country: 'Morocco 🇲🇦',
  customer_city: 'Agadir',
  customer_street: '123 Secret Street',
  customer_apartment: 'Apt 9',
  order_notes: 'Private delivery note',
  payment_method: 'cod',
  items: [
    { product_id: 'CCJ-1', name: 'Ring', price: 300, quantity: 2, selected_size: 'M', image: '' },
    { product_id: 'CCJ-2', name: 'Bracelet', price: 150, quantity: 1, selected_size: 'M', image: '' },
  ],
  subtotal: 750,
  shipping_cost: 0,
  discount_amount: 0,
  discount_code: '',
  total: 750,
  idempotency_key: 'idem',
  access_token_hash: 'hash',
  created_at: '2026-01-01T00:00:00.000Z',
  status: 'pending',
};

const event = buildOrderPlacedEvent({
  order: fakeOrder,
  fbp: 'fb.1.1700000000000.abc123',
  fbc: 'fb.1.1700000000000.def456',
  clientIpAddress: '203.0.113.10, 10.0.0.1',
  clientUserAgent: 'TestAgent/1.0',
  eventSourceUrl: 'https://www.ccjaouhara.com/checkout',
  nowSeconds: 1767225600,
});

assert.equal(event.event_name, 'OrderPlaced');
assert.equal(event.event_id, 'orderplaced:order_123');
assert.equal(event.action_source, 'website');
assert.equal(event.event_source_url, 'https://www.ccjaouhara.com/checkout');
assert.equal(event.event_time, 1767225600);
assert.equal(event.custom_data.currency, 'MAD');
assert.equal(event.custom_data.value, 750);
assert.equal(event.custom_data.order_id, 'order_123');
assert.deepEqual(event.custom_data.content_ids, ['CCJ-1', 'CCJ-2']);
assert.equal(event.custom_data.num_items, 3);

const userData = event.user_data as Record<string, any>;
assert.deepEqual(userData.em, [sha256(normalizeEmail('Buyer@Example.COM'))]);
assert.deepEqual(userData.ph, [sha256(normalizePhone('+212 600-000-000'))]);
assert.deepEqual(userData.ct, [sha256('agadir')]);
assert.ok(Array.isArray(userData.external_id) && /^[a-f0-9]{64}$/.test(userData.external_id[0]));
assert.equal(userData.fbp, 'fb.1.1700000000000.abc123');
assert.equal(userData.fbc, 'fb.1.1700000000000.def456');
assert.equal(userData.client_ip_address, '203.0.113.10');
assert.equal(userData.client_user_agent, 'TestAgent/1.0');

const serialized = JSON.stringify(event);
assert.ok(!serialized.includes('Sensitive Name'), 'customer name must never be sent');
assert.ok(!serialized.includes('123 Secret Street'), 'street must never be sent');
assert.ok(!serialized.includes('Private delivery note'), 'order notes must never be sent');
assert.ok(!serialized.includes('Apt 9'), 'apartment must never be sent');
assert.ok(!serialized.includes('Buyer@Example.COM'), 'raw email must never be sent');

// Invalid attribution cookies are dropped.
const eventNoCookies = buildOrderPlacedEvent({ order: fakeOrder, fbp: 'evil', fbc: 'evil' });
assert.equal((eventNoCookies.user_data as any).fbp, undefined);
assert.equal((eventNoCookies.user_data as any).fbc, undefined);

// ---------------------------------------------------------------------------
// sendMetaEvent: payload, Graph URL, error handling, timeout
// ---------------------------------------------------------------------------
async function testSend(): Promise<void> {
  const calls: Array<{ url: string; body: any }> = [];
  const fetchImpl = (async (url: string, init: any) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => '' } as any;
  }) as unknown as typeof fetch;

  const okResult = await sendMetaEvent({ ...enabled, testEventCode: 'TEST123' }, event, { fetchImpl });
  assert.equal(okResult.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith('https://graph.facebook.com/v23.0/1099533309801711/events'));
  assert.ok(calls[0].url.includes('access_token=test-token-value'));
  assert.equal(calls[0].body.data[0].event_id, 'orderplaced:order_123');
  assert.equal(calls[0].body.data[0].event_name, 'OrderPlaced');
  assert.equal(calls[0].body.test_event_code, 'TEST123');

  // HTTP failure is reported but never throws.
  const httpFail = (async () =>
    ({ ok: false, status: 500, text: async () => 'server error' }) as any) as unknown as typeof fetch;
  const httpResult = await sendMetaEvent(enabled, event, { fetchImpl: httpFail });
  assert.equal(httpResult.ok, false);
  assert.equal(httpResult.status, 500);
  assert.ok(!String(httpResult.error).includes('test-token-value'), 'token must not leak into errors');

  // Even a Meta error that echoes the request URL must be redacted.
  const tokenEcho = (async () =>
    ({
      ok: false,
      status: 400,
      text: async () => 'bad request: https://graph.facebook.com/v23.0/1/events?access_token=test-token-value&x=1',
    }) as any) as unknown as typeof fetch;
  const tokenEchoResult = await sendMetaEvent(enabled, event, { fetchImpl: tokenEcho });
  assert.equal(tokenEchoResult.ok, false);
  assert.ok(!String(tokenEchoResult.error).includes('test-token-value'), 'echoed token must be redacted');
  assert.ok(String(tokenEchoResult.error).includes('access_token=[redacted]'), 'redaction must be explicit');

  // Network failure is reported but never throws.
  const netFail = (async () => {
    throw new Error('network down');
  }) as unknown as typeof fetch;
  const netResult = await sendMetaEvent(enabled, event, { fetchImpl: netFail });
  assert.equal(netResult.ok, false);
  assert.match(String(netResult.error), /network down/);

  // A network error that includes the URL must not expose the token.
  const leakyNetFail = (async () => {
    throw new Error('failed https://graph.facebook.com/v23.0/1/events?access_token=test-token-value');
  }) as unknown as typeof fetch;
  const leakyNetResult = await sendMetaEvent(enabled, event, { fetchImpl: leakyNetFail });
  assert.equal(leakyNetResult.ok, false);
  assert.ok(!String(leakyNetResult.error).includes('test-token-value'), 'network token must be redacted');

  // Abort/timeout path is bounded and reported.
  const hangingFetch = ((_url: string, init: any) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    })) as unknown as typeof fetch;
  const timeoutResult = await sendMetaEvent(enabled, event, {
    fetchImpl: hangingFetch,
    timeoutMs: 500,
  });
  assert.equal(timeoutResult.ok, false);
  assert.equal(timeoutResult.error, 'timeout');

  // A disabled config is skipped without any network call.
  const disabledResult = await sendMetaEvent(
    { ...enabled, enabled: false, reason: 'disabled' },
    event,
    { fetchImpl }
  );
  assert.equal(disabledResult.ok, false);
  assert.equal(disabledResult.skipped, true);
}

// ---------------------------------------------------------------------------
// i18n coverage for the new marketing consent category
// ---------------------------------------------------------------------------
for (const locale of ['en', 'fr', 'ar']) {
  const source = read(`src/i18n/${locale}.ts`);
  assert.ok(source.includes('marketing:'), `${locale} must define the marketing label`);
  assert.ok(source.includes('marketingDesc:'), `${locale} must explain marketing tracking`);
  assert.ok(source.includes('_fbp'), `${locale} privacy policy must mention Meta cookies`);
  assert.ok(!/No advertising pixels|Aucun pixel publicitaire|لا نستخدم أي بكسلات إعلانية/.test(source), `${locale} must not claim that advertising pixels are absent`);
}

await testSend();

console.log('Meta tracking tests passed');
