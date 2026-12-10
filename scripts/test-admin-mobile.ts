import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Static regression suite for the iPhone admin shell and admin-only PWA.
// It contacts no live service and performs no destructive operation.
process.env.NODE_ENV = 'test';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(packageRoot, relativePath), 'utf8');

const appSource = read('src/App.tsx');
const entrySource = read('src/pages/AdminDashboardEntry.tsx');
const mobileSource = read('src/pages/AdminDashboardMobile.tsx');
const hookSource = read('src/hooks/useAdminShellMode.ts');
const tabBarSource = read('src/components/AdminMobileTabBar.tsx');
const confirmSource = read('src/components/AdminMobileConfirmSheet.tsx');
const toastSource = read('src/components/ToastContainer.tsx');
const cssSource = read('src/index.css');
const adminHtml = read('admin.html');
const indexHtml = read('index.html');
const manifestRaw = read('public/admin-manifest.webmanifest');
const manifest = JSON.parse(manifestRaw) as Record<string, any>;
const viteSource = read('vite.config.ts');
const vercelRaw = read('vercel.json');
const vercel = JSON.parse(vercelRaw) as Record<string, any>;
const serverSource = read('server.ts');
const packageJson = JSON.parse(read('package.json')) as Record<string, any>;

// --- Mobile/Admin shell protection -----------------------------------------------------
// AdminDashboardMobile.tsx is intentionally excluded because the compare-at
// price feature adds product-form fields to this shell. The remaining shell
// files must stay unchanged from origin/main.
const protectedFiles = [
  'src/pages/AdminDashboardEntry.tsx',
  'src/components/AdminMobileTabBar.tsx',
  'src/components/AdminMobileConfirmSheet.tsx',
  'src/hooks/useAdminShellMode.ts',
  'admin.html',
  'index.html',
];
const changedProtected = execFileSync('git', ['diff', '--name-only', 'origin/main', '--', ...protectedFiles], {
  cwd: packageRoot,
  encoding: 'utf8',
}).trim();
assert.equal(changedProtected, '', `protected admin/mobile shell files changed from origin/main: ${changedProtected}`);

assert.match(entrySource, /import AdminDashboard from '\.\/AdminDashboard'/);
assert.match(entrySource, /import AdminDashboardMobile from '\.\/AdminDashboardMobile'/);
assert.match(entrySource, /useMobileShell \? <AdminDashboardMobile \{\.\.\.props\} \/> : <AdminDashboard \{\.\.\.props\} \/>/);
assert.match(appSource, /<Route path="\/admin" element=\{<AdminDashboardEntry/);
assert.ok(!appSource.includes('<Route path="/admin" element={<AdminDashboard '), 'desktop dashboard must be reached through the entry wrapper only');

// Storefront chrome is suppressed only in the mobile admin shell.
// The shell hook receives the existing `isAdminRoute` boolean, which is derived
// from the same `currentPage === 'admin'` condition. Production behaviour is
// unchanged; this assertion was stale relative to origin/main.
assert.match(appSource, /const isAdminRoute = currentPage === 'admin';/);
assert.match(appSource, /useAdminShellMode\(isAdminRoute\)/);
assert.match(appSource, /!isMobileAdminShell && <Marquee/);
assert.match(appSource, /\{!isMobileAdminShell && \([\s\S]*?<Suspense[\s\S]*?<Navbar/);
assert.match(appSource, /!isMobileAdminShell && isCartOpen/);
assert.match(appSource, /\{!isMobileAdminShell && \(\s*<MobileBottomNav/);
assert.match(appSource, /\{!isMobileAdminShell && \([\s\S]*?<Suspense[\s\S]*?<Footer/);
assert.match(appSource, /<ToastContainer placement=\{isMobileAdminShell \? 'admin-mobile' : 'default'\} \/>/);
assert.match(appSource, /!isMobileAdminShell && <CookieConsentBanner \/>/);
assert.match(toastSource, /placement === 'admin-mobile' \? 'admin-mobile-toasts' : 'fixed bottom-6 right-6/);

// --- Route selection --------------------------------------------------------
assert.match(hookSource, /max-width: 767px/);
assert.match(hookSource, /display-mode: standalone/);
assert.match(hookSource, /standalone === true/);
assert.ok(!/localStorage|sessionStorage|indexedDB|serviceWorker/.test(hookSource));

// --- Five complete admin sections ------------------------------------------
assert.match(tabBarSource, /type AdminTab = 'products' \| 'orders' \| 'messages' \| 'subscribers' \| 'reviews'/);
assert.equal((tabBarSource.match(/products: Package|orders: ShoppingBag|messages: Mail|subscribers: Users|reviews: Star/g) || []).length, 5);
for (const tab of ['products', 'orders', 'messages', 'subscribers', 'reviews']) {
  assert.ok(mobileSource.includes(`activeTab === '${tab}'`), `${tab} section must exist`);
}

const requiredEndpoints = [
  '/api/admin/session',
  '/api/admin/login',
  '/api/admin/logout',
  '/api/orders',
  '/api/messages',
  '/api/newsletter',
  '/api/reviews',
  '/api/products',
  '/api/upload',
  '/access-token/rotate',
];
for (const endpoint of requiredEndpoints) {
  assert.ok(mobileSource.includes(endpoint), `mobile admin must use ${endpoint}`);
}

// Admin mutations and state.
for (const snippet of [
  "credentials: 'same-origin'",
  "cache: 'no-store'",
  'SessionExpiredError',
  'clearPrivateState',
  'handleSessionExpired',
  'handleLogin',
  'handleLogout',
  'handleStatusChange',
  'confirmDeleteOrder',
  'confirmRotateAccess',
  'markMessageRead',
  'deleteMessage',
  'deleteSubscriber',
  'moderateReview',
  'deleteReview',
  'submitProduct',
  'confirmDeleteProduct',
  'handleImageUpload',
  'AdminMobileConfirmSheet',
]) {
  assert.ok(mobileSource.includes(snippet), `mobile admin must implement ${snippet}`);
}

// Availability, statuses, contact, deletion and access-code safeguards.
assert.match(mobileSource, /awaiting_availability/);
assert.match(mobileSource, /confirmAvailability/);
assert.match(mobileSource, /markUnavailable/);
assert.match(mobileSource, /https:\/\/wa\.me\//);
assert.match(mobileSource, /encodeURIComponent\(t\('admin\.ordersTable\.contactWhatsappMessage'/);
assert.match(mobileSource, /order\.order_notes/, 'notes remain internal to Admin');
assert.match(mobileSource, /rotatedAccess/);
assert.ok(!/accessToken[\s\S]{0,120}localStorage/.test(mobileSource));

// No product field, variant or inventory policy may be omitted.
for (const field of [
  'name:',
  'description:',
  'price:',
  'compareAtPrice:',
  'stock:',
  'category:',
  'material:',
  'color:',
  'images:',
  'seoTitle:',
  'metaDescription:',
  'slug:',
  'imageAltText:',
  'tags:',
  'primaryKeyword:',
  'secondaryKeywords:',
  'variants: editingProduct?.variants',
  'inventory_policy: editingProduct?.inventory_policy',
]) {
  assert.ok(mobileSource.includes(field), `product payload must preserve ${field}`);
}

assert.match(confirmSource, /role="alertdialog"/);
assert.match(confirmSource, /aria-modal="true"/);

// Localization coverage for new admin chrome.
for (const locale of ['en', 'fr', 'ar']) {
  const source = read(`src/i18n/${locale}.ts`);
  assert.match(source, /\n    mobile: \{/, `${locale} must define admin.mobile`);
  assert.ok(source.includes("title: 'CCJAOUHARA Admin'"), `${locale} must localize the admin PWA title`);
  assert.ok(source.includes('sessionExpired:'), `${locale} must localize session expiry`);
  assert.ok(source.includes('offline:'), `${locale} must localize offline state`);
}

// --- Touch layout -----------------------------------------------------------
for (const rule of [
  '.admin-mobile-shell',
  '.admin-mobile-header',
  'env(safe-area-inset-top, 0px)',
  '.admin-mobile-content',
  '.admin-mobile-tabbar',
  'grid-template-columns: repeat(5, minmax(0, 1fr))',
  'min-height: 58px',
  'env(safe-area-inset-bottom, 0px)',
  '.admin-mobile-sheet',
  '.admin-mobile-toasts',
]) {
  assert.ok(cssSource.includes(rule), `mobile admin CSS must include ${rule}`);
}

// --- Admin-only PWA ---------------------------------------------------------
assert.ok(adminHtml.includes('<title>CCJAOUHARA Admin</title>'));
assert.match(adminHtml, /name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/);
assert.match(adminHtml, /name="apple-mobile-web-app-capable" content="yes"/);
assert.match(adminHtml, /name="mobile-web-app-capable" content="yes"/);
assert.match(adminHtml, /name="apple-mobile-web-app-status-bar-style" content="black-translucent"/);
assert.match(adminHtml, /name="apple-mobile-web-app-title" content="CCJA Admin"/);
assert.match(adminHtml, /rel="manifest" href="\/admin-manifest\.webmanifest"/);
assert.match(adminHtml, /rel="apple-touch-icon" href="\/admin-icon-180\.png"/);
assert.ok(!/gtag|dataLayer|G-CDFRLYK1W3|googletagmanager/.test(adminHtml), 'admin document must not load analytics');
assert.ok(!indexHtml.includes('admin-manifest.webmanifest'), 'storefront document must not gain admin PWA metadata');
assert.ok(!indexHtml.includes('apple-mobile-web-app-capable'), 'storefront document must not become an installable admin app');

assert.equal(manifest.name, 'CCJAOUHARA Admin');
assert.equal(manifest.short_name, 'CCJA Admin');
assert.equal(manifest.start_url, '/admin');
assert.equal(manifest.scope, '/admin');
assert.equal(manifest.display, 'standalone');
assert.equal(manifest.theme_color, '#1F1A17');
assert.equal(manifest.background_color, '#F8F5EF');
assert.equal(manifest.icons.length, 2);
assert.deepEqual(manifest.icons.map((icon: any) => icon.sizes), ['192x192', '512x512']);
assert.ok(!/serviceWorker|service_worker|sw\.js/i.test(manifestRaw));

for (const [file, size] of [
  ['public/admin-icon-180.png', 180],
  ['public/admin-icon-192.png', 192],
  ['public/admin-icon-512.png', 512],
] as const) {
  const buffer = fs.readFileSync(path.join(packageRoot, file));
  assert.equal(buffer.subarray(1, 4).toString(), 'PNG', `${file} must be PNG`);
  assert.equal(buffer.readUInt32BE(16), size, `${file} width`);
  assert.equal(buffer.readUInt32BE(20), size, `${file} height`);
}

// --- Build and hosting compatibility ---------------------------------------
assert.match(viteSource, /main: path\.resolve\(__dirname, 'index\.html'\)/);
assert.match(viteSource, /admin: path\.resolve\(__dirname, 'admin\.html'\)/);
assert.equal(vercel.hasOwnProperty('functions'), true);
assert.equal(vercel.schedules['telegram-order-notifications'].path, '/api/telegram/process-outbox');
assert.equal(vercel.schedules['telegram-order-notifications'].schedule, '*/15 * * * *');
const rewriteSources = vercel.rewrites.map((rewrite: any) => rewrite.source);
// Matches the production rewrite order on origin/main, including the merchant
// feed that was added after this assertion was first written.
assert.deepEqual(rewriteSources, [
  '/sitemap.xml',
  '/google-merchant-feed.xml',
  '/blog/:slug',
  '/api/:path*',
  '/admin',
  '/((?!api/).*)',
]);
assert.equal(vercel.rewrites.find((rewrite: any) => rewrite.source === '/admin').destination, '/admin.html');
assert.equal(vercel.rewrites.at(-1).destination, '/index.html');
assert.match(serverSource, /app\.get\('\/admin', async \(req, res, next\) => \{/);
assert.match(serverSource, /vite\.transformIndexHtml\(req\.originalUrl, template\)/);
assert.match(serverSource, /app\.get\('\/admin', \(req, res\) => \{\s*res\.sendFile\(path\.join\(distPath, 'admin\.html'\)\);/);
assert.ok(serverSource.indexOf("app.get('/admin'") < serverSource.indexOf("app.use(express.static(distPath))"));
assert.match(serverSource, /app\.use\(express\.static\(distPath\)\)/);
assert.equal(packageJson.scripts['test:admin-mobile'], 'tsx scripts/test-admin-mobile.ts');

// --- Privacy: no offline customer/admin data -------------------------------
for (const [name, source] of Object.entries({
  entrySource,
  mobileSource,
  hookSource,
  tabBarSource,
  confirmSource,
  toastSource,
  adminHtml,
  manifestRaw,
})) {
  assert.ok(!/serviceWorker|service_worker|navigator\.serviceWorker/i.test(source), `${name} must not register a service worker`);
  assert.ok(!/localStorage|sessionStorage|indexedDB/i.test(source), `${name} must not persist private admin data`);
}
assert.ok(!/serviceWorker|navigator\.serviceWorker|ccjaouhara_admin|admin_session|admin_data/i.test(appSource));

console.log('Admin mobile + PWA static checks passed.');
console.log('Checked: desktop parity guards, 5 sections, existing APIs, admin-only PWA, routing, privacy.');
