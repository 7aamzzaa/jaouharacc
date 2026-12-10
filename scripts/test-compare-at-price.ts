import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getDisplayCompareAtPrice,
  normalizeStoredCompareAtPrice,
  parseCompareAtPriceInput,
} from '../src/data/productPricing';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(packageRoot, relativePath), 'utf8');

// --- Pure pricing helper -----------------------------------------------------
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: 299 }), 299);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: '299' as unknown as number }), 299);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: null }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: undefined }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: 0 }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: -1 }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: 219 }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: 199 }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: Number.NaN }), null);
assert.equal(getDisplayCompareAtPrice({ price: 219, compareAtPrice: 'not-a-number' as unknown as number }), null);
assert.equal(getDisplayCompareAtPrice(null), null);

assert.equal(normalizeStoredCompareAtPrice(299), 299);
assert.equal(normalizeStoredCompareAtPrice('299'), 299);
assert.equal(normalizeStoredCompareAtPrice(0), null);
assert.equal(normalizeStoredCompareAtPrice(-1), null);
assert.equal(normalizeStoredCompareAtPrice(''), null);
assert.equal(normalizeStoredCompareAtPrice(undefined), null);

assert.deepEqual(parseCompareAtPriceInput(undefined, 219), { status: 'missing' });
assert.deepEqual(parseCompareAtPriceInput(null, 219), { status: 'clear' });
assert.deepEqual(parseCompareAtPriceInput('', 219), { status: 'clear' });
assert.deepEqual(parseCompareAtPriceInput('   ', 219), { status: 'clear' });
assert.deepEqual(parseCompareAtPriceInput('299', 219), { status: 'valid', value: 299 });
assert.deepEqual(parseCompareAtPriceInput(219, 219), { status: 'invalid', reason: 'not-greater-than-price' });
assert.deepEqual(parseCompareAtPriceInput(199, 219), { status: 'invalid', reason: 'not-greater-than-price' });
assert.deepEqual(parseCompareAtPriceInput(0, 219), { status: 'invalid', reason: 'not-positive' });
assert.deepEqual(parseCompareAtPriceInput('abc', 219), { status: 'invalid', reason: 'not-a-number' });

// --- Storefront presentation ------------------------------------------------
const productCardSource = read('src/components/ProductCard.tsx');
assert.match(productCardSource, /getDisplayCompareAtPrice/);
assert.match(productCardSource, /<del/);
assert.match(productCardSource, /common\.compareAtPrice/);
assert.match(productCardSource, /formatPrice\(compareAtPrice\)/);
assert.ok(
  productCardSource.indexOf('{formatPrice(product.price)}') < productCardSource.indexOf('{formatPrice(compareAtPrice)}'),
  'the current selling price must be rendered before the reference price',
);
assert.match(productCardSource, /flex-wrap/);

const productDetailSource = read('src/pages/ProductDetail.tsx');
assert.match(productDetailSource, /getDisplayCompareAtPrice/);
assert.match(productDetailSource, /formatDhPrice\(displayCompareAtPrice\)/);
assert.match(productDetailSource, /formatPrice\(compareAtPrice\)/);
assert.match(productDetailSource, /common\.compareAtPrice/);
assert.match(productDetailSource, /flex-wrap/);
assert.ok(
  productDetailSource.indexOf('{formatDhPrice(product.price)}') < productDetailSource.indexOf('{formatDhPrice(displayCompareAtPrice)}'),
  'the current selling price must be rendered before the reference price',
);

const searchResultCardSource = read('src/components/search/SearchResultCard.tsx');
assert.match(searchResultCardSource, /getDisplayCompareAtPrice/);
assert.match(searchResultCardSource, /formatPrice\(compareAtPrice\)/);
assert.match(searchResultCardSource, /<del/);
assert.match(searchResultCardSource, /flex-wrap/);

// --- Admin desktop and mobile ------------------------------------------------
const adminDesktopSource = read('src/pages/AdminDashboard.tsx');
assert.match(adminDesktopSource, /formCompareAtPrice/);
assert.match(adminDesktopSource, /setFormCompareAtPrice\(''\)/);
assert.match(adminDesktopSource, /setFormCompareAtPrice\(product\.compareAtPrice == null/);
assert.match(adminDesktopSource, /compareAtPrice,/);
assert.match(adminDesktopSource, /admin\.form\.compareAtPrice/);
assert.match(adminDesktopSource, /admin\.form\.compareAtPriceInvalid/);
assert.match(adminDesktopSource, /product-compare-at-price/);

const adminMobileSource = read('src/pages/AdminDashboardMobile.tsx');
assert.match(adminMobileSource, /compareAtPrice: string/);
assert.match(adminMobileSource, /compareAtPrice: ''/);
assert.match(adminMobileSource, /compareAtPrice: product\.compareAtPrice == null/);
assert.match(adminMobileSource, /compareAtPrice,/);
assert.match(adminMobileSource, /admin\.form\.compareAtPrice/);
assert.match(adminMobileSource, /flex-wrap/);

// --- Backend and old-client compatibility -----------------------------------
const serverSource = read('server.ts');
assert.match(serverSource, /parseCompareAtPriceInput/);
assert.match(serverSource, /normalizeStoredCompareAtPrice/);
assert.match(serverSource, /compareAtPrice,/);
assert.match(serverSource, /raw\.compareAtPrice === undefined/);
assert.match(serverSource, /normalizeStoredCompareAtPrice\(existing\.compareAtPrice\)/);
assert.match(serverSource, /const subtotal = resolved\.reduce\(\(sum, r\) => sum \+ r\.product\.price \* r\.quantity, 0\)/);
assert.match(serverSource, /price: r\.product\.price/);
assert.match(serverSource, /<g:price>\$\{escapeXml\(product\.price\.toFixed\(2\)\)\} MAD<\/g:price>/);

const orderStart = serverSource.indexOf("app.post('/api/orders'");
const orderEnd = serverSource.indexOf("app.get('/api/orders/:id'", orderStart);
assert.ok(orderStart >= 0 && orderEnd > orderStart, 'order creation route must be found');
const orderRouteSource = serverSource.slice(orderStart, orderEnd);
assert.ok(!orderRouteSource.includes('compareAtPrice'), 'COD total calculations must not use compareAtPrice');

const feedStart = serverSource.indexOf('export function buildGoogleMerchantFeed');
const feedEnd = serverSource.indexOf('\napp.get', feedStart);
assert.ok(feedStart >= 0 && feedEnd > feedStart, 'Merchant feed function must be found');
assert.ok(!serverSource.slice(feedStart, feedEnd).includes('compareAtPrice'), 'Merchant feed must only use selling price');

const schemaStart = productDetailSource.indexOf('const productSchema');
const schemaEnd = productDetailSource.indexOf('const reviewCarousel', schemaStart);
assert.ok(schemaStart >= 0 && schemaEnd > schemaStart, 'product JSON-LD schema must be found');
const schemaSource = productDetailSource.slice(schemaStart, schemaEnd);
assert.match(schemaSource, /price: product\.price/);
assert.ok(!schemaSource.includes('compareAtPrice'), 'JSON-LD offers.price must remain the selling price');

// --- Checkout, analytics and order submission remain untouched --------------
for (const file of [
  'src/pages/Cart.tsx',
  'src/utils/orderSubmission.ts',
  'src/analytics/ga4.ts',
  'src/analytics/metaPixel.ts',
]) {
  assert.ok(!read(file).includes('compareAtPrice'), `${file} must not use compareAtPrice`);
}

// --- Localization -----------------------------------------------------------
for (const [file, expected] of [
  ['src/i18n/en.ts', "compareAtPrice: 'Previous price'"],
  ['src/i18n/fr.ts', "compareAtPrice: 'Ancien prix'"],
  ['src/i18n/ar.ts', 'compareAtPrice:'],
] as const) {
  assert.ok(read(file).includes(expected), `${file} must include the compare-at label`);
}
for (const file of ['src/i18n/en.ts', 'src/i18n/fr.ts', 'src/i18n/ar.ts']) {
  const source = read(file);
  for (const key of ['compareAtPrice:', 'compareAtPriceHelp:', 'compareAtPriceInvalid:']) {
    assert.ok(source.includes(key), `${file} must include ${key}`);
  }
}

// --- Migration and supporting scripts ---------------------------------------
const migration = read('supabase/migrations/20261210000000_add_product_compare_at_price.sql');
assert.match(migration, /add column if not exists "compareAtPrice" numeric\(10,2\)/);
assert.match(migration, /products_compare_at_price_positive_check/);
assert.ok(!migration.includes('update public.products'), 'migration must not backfill products');
assert.match(read('scripts/migrate-to-supabase.ts'), /compareAtPrice/);
assert.match(read('scripts/recover-products.ts'), /compareAtPrice/);
assert.ok(!fs.existsSync(path.join(packageRoot, 'src/data/originalPrices.ts')), 'the empty static original-price map must be removed');

console.log('compare-at-price tests passed');
