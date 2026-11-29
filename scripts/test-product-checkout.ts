import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Static + helper-level regression suite for the direct product-page COD flow.
// It does not contact any live service and never reads repository secrets.
process.env.NODE_ENV = 'test';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(packageRoot, relativePath), 'utf8');

const productSource = read('src/pages/ProductDetail.tsx');
const cartSource = read('src/pages/Cart.tsx');
const helperSource = read('src/utils/orderSubmission.ts');
const appSource = read('src/App.tsx');
const serverSource = read('server.ts');
const telegramSource = read('src/telegram/outbox.ts');

// --- Product presentation ---------------------------------------------------
assert.match(productSource, /data-testid="product-price-dh"/, 'product price must be marked for DH display');
assert.ok(!/formatPrice\(product\.price\)/.test(productSource), 'product price must not use the global currency formatter');
assert.match(productSource, /function formatDhAmount\(amount: number\): string/);
assert.match(productSource, /`\$\{formatDhAmount\(amount\)\} DH`/, 'DH formatter must append DH');
assert.match(productSource, /formatDhPrice\(product\.price\)/, 'product price must render in DH');
assert.match(productSource, /data-testid="order-summary"/, 'compact order summary must exist');
assert.match(productSource, /data-testid="product-unit-price-dh"/);
assert.match(productSource, /data-testid="product-total-dh"/);
assert.match(productSource, /formatDhPrice\(orderTotalDh\)/, 'dynamic total must render in DH');
assert.match(
  productSource,
  /t\('productDetail\.checkout\.commandButton', \{ total: formatDhAmount\(orderTotalDh\) \}\)/,
  'CTA total must be dynamic and DH-denominated'
);
assert.match(productSource, /data-testid="commander-cta"/);

// Original gallery / options / policy preservation.
assert.match(productSource, /zoom-frame/, 'original zoom gallery must be preserved');
assert.match(productSource, /snap-x snap-mandatory/, 'mobile thumbnail strip must be preserved');
assert.match(productSource, /galleryImages\[activeImageIndex\]/, 'variant image switching must be preserved');
assert.match(productSource, /data-testid="product-variant-selector"/);
assert.match(productSource, /getVariantLabel\(selectedVariant, t\)/);
assert.match(productSource, /setSelectedSize\(opt\.label\)/);
assert.match(productSource, /setQuantity\(Math\.min\(maxQuantity, quantity \+ 1\)\)/, 'quantity must respect stock cap');
assert.match(productSource, /getMaxQuantity\(product\)/);
assert.match(productSource, /isAvailabilityToConfirm\(product\)/);
assert.match(productSource, /availability_to_confirm: true/);
assert.match(productSource, /onAddToCart\(product, quantity,/, 'secondary Add to Bag must remain');

// --- Direct COD checkout ----------------------------------------------------
assert.match(productSource, /data-testid="direct-cod-form"/);
assert.match(productSource, /import \{[^}]*submitCodOrder[^}]*\} from '\.\.\/utils\/orderSubmission'/);
assert.ok(!productSource.includes("fetch('/api/orders'"), 'product page must not duplicate the order API call');
assert.ok(!productSource.includes('onClearCart'), 'direct order must never clear unrelated cart items');
assert.match(
  productSource,
  /onPageChange\('order-confirmation', \{ orderId: result\.orderId \}\)/,
  'confirmation navigation must carry only the order ID'
);
assert.ok(!/params\.set\('(?:email|phone|name|accessToken)'/.test(productSource));

const checkoutForm = productSource.slice(
  productSource.indexOf('data-testid="direct-cod-form"'),
  productSource.indexOf('</form>', productSource.indexOf('data-testid="direct-cod-form"'))
);
assert.ok(!/stripe|credit\s*card|card\s*number|payment_intent/i.test(checkoutForm), 'no card checkout may be added');
assert.ok(!/discount|promo|sold out soon|only \d+ left|fake/i.test(checkoutForm), 'no fake discounts or urgency may be added');
assert.match(checkoutForm, /type="email"/, 'optional email field must exist');
assert.match(checkoutForm, /type="tel"/, 'phone field must exist');
assert.match(checkoutForm, /autoComplete="country-name"/);
assert.match(checkoutForm, /autoComplete="address-level2"/);
assert.match(checkoutForm, /autoComplete="address-line1"/);
assert.match(checkoutForm, /role="alert"/, 'error state must be announced');
assert.match(checkoutForm, /aria-busy=\{codSubmitting\}/, 'loading state must be exposed');
assert.match(checkoutForm, /disabled=\{codSubmitting \|\| isOutOfStock\}/, 'double submission must be blocked');

// --- Shared helper ----------------------------------------------------------
assert.match(helperSource, /payment_method: 'cod'/, 'helper must be COD-only');
assert.match(helperSource, /'X-Idempotency-Key': idempotencyKey/);
assert.match(helperSource, /rememberOrderAccessCode\(result\.id, result\.accessToken\)/, 'one-time token must be stored in session only');
assert.ok(!/new URL|searchParams|encodeURIComponent/.test(helperSource), 'customer data must never enter a URL');
assert.match(cartSource, /submitCodOrder\(/, 'Cart must use the shared helper');
assert.match(cartSource, /onClearCart\(\)/, 'Cart must keep clearing its own cart after checkout');
assert.match(cartSource, /onPageChange\('order-confirmation', \{ orderId: result\.orderId \}\)/);
assert.match(cartSource, /cart\.accessCodeNotice/, 'Cart support-led notice must remain');

// --- Untouched protected flows ---------------------------------------------
assert.match(serverSource, /if \(createdNewOrder\) \{[\s\S]{0,400}enqueueTelegramNotification/);
assert.match(telegramSource, /sendMessage/, 'official Telegram sendMessage path must remain');
assert.match(appSource, /<Route path="\/product\/:slug"/);
assert.ok(!appSource.includes('onClearCart={handleClearCart}') || appSource.includes('<Route path="/cart"'));

const restrictedPaths = [
  'src/components/Navbar.tsx',
  'src/pages/Home.tsx',
  'src/pages/OrderConfirmation.tsx',
  'src/pages/TrackOrder.tsx',
  'src/pages/CheckoutSimulation.tsx',
  'src/App.tsx',
  'src/CurrencyContext.tsx',
  'src/analytics',
  'src/config/analytics.ts',
  'src/telegram',
  'server.ts',
  'serverDB.ts',
  'supabase/migrations',
];
const changedRestricted = execFileSync('git', ['diff', '--name-only', 'origin/main', '--', ...restrictedPaths], {
  cwd: packageRoot,
  encoding: 'utf8',
}).trim();
assert.equal(changedRestricted, '', `protected files must remain unchanged, got:\n${changedRestricted}`);

// --- Locale coverage --------------------------------------------------------
for (const locale of ['en', 'fr', 'ar']) {
  const source = read(`src/i18n/${locale}.ts`);
  assert.match(source, /\n    checkout: \{/, `${locale} must define productDetail.checkout`);
  assert.match(
    source,
    /commandButton:\s*'COMMANDER (?:·|\\u00b7) \{total\} DH'/,
    `${locale} must keep the exact Commander label`
  );
  assert.ok(source.includes('summaryHeading'), `${locale} must translate the order summary`);
  assert.ok(source.includes('codNote'), `${locale} must translate the COD note`);
}

// --- Runtime helper behaviour (mocked, no network) -------------------------
type FetchCall = { url: string; init: RequestInit | undefined };
const fetchCalls: FetchCall[] = [];
const sessionValues = new Map<string, string>();

(globalThis as any).sessionStorage = {
  getItem: (key: string) => sessionValues.get(key) ?? null,
  setItem: (key: string, value: string) => { sessionValues.set(key, value); },
  removeItem: (key: string) => { sessionValues.delete(key); },
};

let nextResponse: { ok: boolean; status?: number; body: Record<string, unknown> } = {
  ok: true,
  body: { id: 'ORD-PRODUCT-TEST', accessToken: 'one-time-token' },
};

(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
  fetchCalls.push({ url, init });
  return {
    ok: nextResponse.ok,
    status: nextResponse.status ?? (nextResponse.ok ? 200 : 400),
    json: async () => nextResponse.body,
  };
};

const { createCodOrderIdempotencyKey, hasRequiredCodFields, submitCodOrder } = await import('../src/utils/orderSubmission.ts');

const customer = {
  customerName: 'Test Customer',
  customerPhone: '+212600000000',
  customerEmail: 'customer@example.test',
  customerCountry: 'Morocco 🇲🇦',
  customerCity: 'Agadir',
  customerStreet: '1 Test Street',
  customerApartment: '',
  orderNotes: '',
};

assert.ok(hasRequiredCodFields(customer));
assert.ok(!hasRequiredCodFields({ ...customer, customerCity: '' }));
assert.match(createCodOrderIdempotencyKey(), /.+/);

const first = await submitCodOrder({
  customer,
  items: [{
    product_id: 'CCJ-TEST',
    quantity: 2,
    selected_size: '',
    variant_id: 'VAR-1',
    variant_label: 'Gold finish / Pink accent',
    availability_to_confirm: false,
  }],
  idempotencyKey: 'fixed-idempotency-key',
}, { requestFailed: 'request failed', invalidResponse: 'invalid response' });

assert.equal(first.orderId, 'ORD-PRODUCT-TEST');
assert.equal(first.createdNewOrder, true);
assert.equal(fetchCalls.length, 1);
assert.equal(fetchCalls[0].url, '/api/orders', 'customer data must not be placed in the URL');
assert.equal((fetchCalls[0].init?.headers as Record<string, string>)['X-Idempotency-Key'], 'fixed-idempotency-key');

const firstBody = JSON.parse(String(fetchCalls[0].init?.body));
assert.equal(firstBody.payment_method, 'cod');
assert.equal(firstBody.customer_email, customer.customerEmail);
assert.equal(firstBody.items[0].product_id, 'CCJ-TEST');
assert.equal(firstBody.items[0].variant_id, 'VAR-1');
assert.equal(firstBody.items[0].quantity, 2);
assert.equal(sessionValues.get('ccjaouhara_order_access:ORD-PRODUCT-TEST'), 'one-time-token');

// Idempotency replay: same key, no new plaintext token, no token overwrite.
nextResponse = { ok: true, body: { id: 'ORD-PRODUCT-TEST' } };
const replay = await submitCodOrder({
  customer,
  items: [{ product_id: 'CCJ-TEST', quantity: 2, selected_size: '' }],
  idempotencyKey: 'fixed-idempotency-key',
}, { requestFailed: 'request failed', invalidResponse: 'invalid response' });
assert.equal(replay.orderId, 'ORD-PRODUCT-TEST');
assert.equal(replay.createdNewOrder, false);
assert.equal(replay.accessToken, undefined);
assert.equal(sessionValues.get('ccjaouhara_order_access:ORD-PRODUCT-TEST'), 'one-time-token');

// Server error text is preserved without leaking request contents.
nextResponse = { ok: false, status: 400, body: { error: 'Missing mandatory order fields' } };
await assert.rejects(
  submitCodOrder({
    customer,
    items: [{ product_id: 'CCJ-TEST', quantity: 1, selected_size: '' }],
    idempotencyKey: 'fixed-idempotency-key',
  }, { requestFailed: 'request failed', invalidResponse: 'invalid response' }),
  /Missing mandatory order fields/
);

console.log('Product checkout regression suite passed.');
