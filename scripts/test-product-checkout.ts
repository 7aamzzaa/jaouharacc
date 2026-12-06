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
  /tForm\('productDetail\.checkout\.commandButton', \{ total: formatDhAmount\(orderTotalDh\) \}\)/,
  'final CTA must be form-language aware, dynamic and DH-denominated'
);
assert.match(productSource, /data-testid="commander-cta"/);
assert.equal((productSource.match(/type="submit"/g) || []).length, 2, 'desktop inline CTA + mobile sticky CTA only');
assert.equal((productSource.match(/onSubmit=\{handleCodSubmit\}/g) || []).length, 1, 'only one direct order submission handler');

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
assert.ok(productSource.includes('bg-[#1F1A17] text-white border-[#1F1A17]'), 'Add to Bag must use Noir Charbon colors');
assert.ok(productSource.includes('hover:bg-[#2A241F] hover:border-[#2A241F]'), 'Add to Bag hover must use premium charcoal hover');
assert.match(productSource, /focus-visible:outline-\[#C5A35C\]/, 'Add to Bag focus ring must be brand gold');
assert.match(productSource, /<ShoppingBag size=\{16\} className="text-white" \/>/, 'Add to Bag icon must be white');

// --- Exact mobile section order --------------------------------------------
const sectionOrders = [...productSource.matchAll(/max-lg:order-(\d+)/g)].map(m => Number(m[1]));
assert.deepEqual(
  [...new Set(sectionOrders)].sort((a, b) => a - b),
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  'mobile grid must expose the exact 10-step section sequence'
);

// --- Removed product sections ----------------------------------------------
assert.ok(!productSource.includes('productDetail.specs'), 'technical specifications must be removed');
assert.ok(!productSource.includes('productDetail.sections.care.'), 'jewelry care guide must be removed');
assert.ok(!productSource.includes('productDetail.sections.delivery.'), 'estimated delivery must be removed');
assert.ok(!productSource.includes('productDetail.sections.recently.'), 'recently purchased must be removed');
assert.ok(productSource.includes('productDetail.sections.promise.heading'), 'Our Promise must remain');
assert.ok(productSource.includes('productDetail.sections.style.heading'), 'Complete The Look must remain');

// --- Product recommendations ------------------------------------------------
assert.ok(
  productSource.includes('grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-6'),
  'recommendations must use a 2x2 mobile grid while keeping the desktop column layout'
);
assert.ok(
  productSource.includes('grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6'),
  'the recently viewed grid must remain unchanged'
);
assert.match(productSource, /uniqueRelated[\s\S]{0,220}shuffled\.slice\(0, 4\)/, 'recommendations must stay deduplicated and capped at four');
assert.match(productSource, /data-testid="product-price-dh"[\s\S]{0,260}formatDhPrice\(product\.price\)/);
assert.match(productSource, /productDetail\.checkout\.codReassurance/, 'availability block must include COD reassurance');
assert.match(productSource, /data-testid="scroll-to-cod-form"[\s\S]{0,600}productDetail\.checkout\.scrollCta/);
assert.match(
  productSource,
  /type="button"[\s\S]{0,160}onClick=\{handleScrollToCodForm\}/,
  'upper CTA must be a non-submitting scroll button'
);
const renderedSelectorIndex = productSource.indexOf('{variantSelector ||');
assert.ok(
  productSource.indexOf('data-testid="scroll-to-cod-form"') < renderedSelectorIndex,
  'upper COD CTA must come before the rendered selectors'
);
assert.ok(
  renderedSelectorIndex < productSource.indexOf('data-testid="direct-cod-form"'),
  'selectors must come before the integrated checkout card'
);
assert.ok(
  productSource.indexOf('{translatedDescription}') > productSource.indexOf('data-testid="direct-cod-form"'),
  'description must come after the integrated checkout card'
);

// --- Independent trilingual inline form ------------------------------------
assert.match(productSource, /useState<Lang>\(lang\)/, 'form language must default to the storefront language');
assert.match(productSource, /setFormLang\(code\)/, 'form language selector must update local language state');
assert.match(productSource, /formLangTouchedRef/, 'global language changes must not overwrite an explicit form choice');
assert.match(productSource, /dir=\{formLang === 'ar' \? 'rtl' : 'ltr'\}/, 'Arabic must use RTL, French/English LTR');
assert.match(productSource, /lang=\{formLang\}/);
assert.match(productSource, /\(\['fr', 'ar', 'en'\] as Lang\[\]\)/, 'selector order must be FR | العربية | EN');
assert.match(productSource, /code === 'ar' \? 'العربية' : code\.toUpperCase\(\)/);
assert.match(productSource, /aria-pressed=\{formLang === code\}/);
assert.match(productSource, /focus-visible:outline-champagne-700/, 'selector focus state must be visible');
assert.match(productSource, /aria-label=\{tForm\('productDetail\.checkout\.languageAria'\)\}/);
assert.match(productSource, /placeholder=\{tForm\('productDetail\.checkout\.placeholders\./, 'placeholders must be localized');
assert.match(productSource, /tForm\('productDetail\.checkout\.phoneHelp'\)/, 'help text must be localized');
assert.match(productSource, /tForm\('productDetail\.checkout\.requiredError'\)/, 'validation errors must be localized');
assert.ok(!/params\.set\('lang'/.test(productSource), 'form language must not be put in the URL');
assert.equal((productSource.match(/setQuantity\(Math\.min\(maxQuantity, quantity \+ 1\)\)/g) || []).length, 1, 'only one quantity stepper may exist');

// --- Simplified four-field form + collapsed optional details ----------------
assert.match(productSource, /useState\('Morocco 🇲🇦'\)/, 'existing backend country value must be preserved by default');
assert.match(productSource, /useState\(false\)/, 'optional details must start collapsed');
assert.match(productSource, /data-testid="optional-fields-toggle"/);
assert.match(productSource, /aria-expanded=\{showOptionalFields\}/);
assert.match(productSource, /aria-controls="cod-optional-fields"/);
assert.match(productSource, /data-testid="cod-optional-fields"/);
assert.match(productSource, /tForm\('productDetail\.checkout\.optionalHeading'\)/, 'optional heading must be localized');
assert.match(productSource, /value=\{codCustomerEmail\}/);
assert.match(productSource, /value=\{codCustomerApartment\}/);
assert.match(productSource, /value=\{codOrderNotes\}/);
assert.match(productSource, /autoComplete="tel"\s+dir=\{formLang === 'ar' \? 'rtl' : 'ltr'\}/, 'phone input must follow form direction in AR/FR/EN');

// --- Mobile sticky COMMANDER bar --------------------------------------------
assert.match(productSource, /data-testid="sticky-commander-bar"/);
assert.ok(
  productSource.includes('fixed bottom-[calc(var(--mobile-bottom-nav-height)_+_env(safe-area-inset-bottom,0px)_+_15px)] left-4 right-[82px] z-50 sm:bottom-6 sm:right-[92px] md:hidden'),
  'sticky bar must be mobile-only, align with WhatsApp and respect safe-area/bottom nav'
);
assert.ok(!productSource.includes('+ 84px'), 'old raised sticky position must be gone');
assert.match(productSource, /id="cod-order-form"/);
assert.match(productSource, /form="cod-order-form"/, 'sticky CTA must submit the existing form');
assert.match(productSource, /onClick=\{handleStickySubmitClick\}/);
assert.match(productSource, /validateCodFormForFeedback/, 'sticky CTA must validate before submitting');
assert.match(productSource, /checkValidity\(\)/, 'native field validity must be respected');
assert.match(productSource, /block: 'center'/, 'invalid field must be scrolled into view smoothly');
assert.match(productSource, /space-y-20 pb-40 md:pb-0/, 'sticky-bar runway must live at the end of the product content');
assert.ok(!/grid-cols-12[^"]*pb-40/.test(productSource), 'the product grid must not add blank space before the FAQ');
assert.ok(!productSource.includes('h-56 md:hidden'), 'checkout card must not contain an empty spacer');
assert.match(productSource, /hidden w-full min-h-\[60px\][\s\S]{0,320}md:flex/, 'inline CTA must be desktop-only on mobile');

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
assert.match(checkoutForm, /autoComplete="name"/, 'full name field must exist');
assert.match(checkoutForm, /autoComplete="address-level2"/, 'city field must exist');
assert.match(checkoutForm, /autoComplete="address-line1"/, 'full address field must exist');
assert.ok(!checkoutForm.includes('autoComplete="country-name"'), 'country must not render as a large input');
assert.match(checkoutForm, /role="alert"/, 'error state must be announced');
assert.match(checkoutForm, /aria-busy=\{codSubmitting\}/, 'loading state must be exposed');
assert.match(checkoutForm, /disabled=\{codSubmitting \|\| isOutOfStock\}/, 'double submission must be blocked');
assert.ok(
  checkoutForm.indexOf('autoComplete="name"') < checkoutForm.indexOf('data-testid="order-summary"'),
  'order summary must be BELOW the customer form'
);
assert.ok(
  checkoutForm.indexOf('data-testid="order-summary"') < checkoutForm.indexOf('data-testid="commander-cta"'),
  'final CTA must sit immediately after the total'
);
assert.match(checkoutForm, /tForm\('productDetail\.checkout\.supportNote'\)/, 'support-led COD note must sit below the CTA');
assert.match(checkoutForm, /galleryImages\[activeImageIndex\] \|\| galleryImages\[0\]/, 'summary must use the selected product thumbnail');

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
  'src/CurrencyContext.tsx',
  // Analytics files are intentionally extended by the consent-gated Meta
  // tracking MVP. Order, checkout, Telegram and database flows stay protected.
  'src/telegram',
  'serverDB.ts',
  'supabase/migrations',
];
const changedRestricted = execFileSync('git', ['diff', '--name-only', 'origin/main', '--', ...restrictedPaths], {
  cwd: packageRoot,
  encoding: 'utf8',
}).trim();
// The desktop blog manager adds an additive migration. Existing migrations and
// checkout/order flows remain protected; only this reviewed new file is allowed.
const allowedBlogMigration = 'supabase/migrations/20261201000000_blog_manager.sql';
const unexpectedRestricted = changedRestricted
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && line !== allowedBlogMigration)
  .join('\n');
assert.equal(unexpectedRestricted, '', `protected files must remain unchanged, got:\n${unexpectedRestricted}`);

// --- Locale coverage --------------------------------------------------------
const expectedCommandLabels: Record<string, RegExp> = {
  en: /commandButton:\s*'ORDER · \{total\} DH'/,
  fr: /commandButton:\s*'COMMANDER \\u00b7 \{total\} DH'/,
  ar: /commandButton:\s*'اطلب · \{total\} DH'/,
};
const expectedOptionalHeadings: Record<string, string> = {
  en: 'Additional information (optional)',
  fr: 'Informations suppl\\u00e9mentaires (optionnel)',
  ar: 'معلومات إضافية (اختياري)',
};
for (const locale of ['en', 'fr', 'ar']) {
  const source = read(`src/i18n/${locale}.ts`);
  assert.match(source, /\n    checkout: \{/, `${locale} must define productDetail.checkout`);
  assert.match(source, expectedCommandLabels[locale], `${locale} must localize the final Commander label`);
  assert.ok(source.includes(`optionalHeading: '${expectedOptionalHeadings[locale]}'`), `${locale} must translate the optional section heading`);
  assert.match(source, /emailError:/, `${locale} must translate invalid-email feedback`);
  assert.match(source, /scrollCta:/, `${locale} must translate the upper COD CTA`);
  assert.match(source, /codReassurance:/, `${locale} must translate COD reassurance`);
  assert.match(source, /languageLabel:/, `${locale} must translate the form language label`);
  assert.match(source, /languageAria:/, `${locale} must translate the form language aria label`);
  assert.match(source, /supportNote:/, `${locale} must translate the support-led COD note`);
  assert.match(source, /phoneHelp:/, `${locale} must translate field help text`);
  assert.match(source, /placeholders:\s*\{/, `${locale} must translate placeholders`);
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
