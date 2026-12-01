import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(packageRoot, relativePath), 'utf8');

console.log('Running Blog Manager regression tests...');

// 1) Legacy blog files must not exist
assert.equal(fs.existsSync(path.join(packageRoot, 'src/data/defaultBlogPosts.ts')), false, 'src/data/defaultBlogPosts.ts must be removed');
assert.equal(fs.existsSync(path.join(packageRoot, 'src/i18n/blogTranslations.ts')), false, 'src/i18n/blogTranslations.ts must be removed');
assert.equal(fs.existsSync(path.join(packageRoot, 'scripts/generate-sitemap.ts')), false, 'scripts/generate-sitemap.ts must be removed');
assert.equal(fs.existsSync(path.join(packageRoot, 'public/sitemap.xml')), false, 'public/sitemap.xml must be removed');

// 2) Migration has reserved slugs and tables
const migration = read('supabase/migrations/20261201000000_blog_manager.sql');
const reservedSlugs = [
  '2026-jewelry-trends',
  'sustainable-luxury-jewelry',
  'how-to-layer-necklaces',
  'mixing-metals-guide',
  'jewelry-gift-guide',
  'birthstone-jewelry-guide',
  'clean-store-gold-jewelry',
  'jewelry-care-mistakes',
  'desk-to-dinner-jewelry',
  'power-of-statement-earrings',
  'sahara-collection-launch',
  'behind-design-moroccan-heritage',
  'top-trends-in-womens-accessories',
];
for (const slug of reservedSlugs) {
  assert.ok(migration.includes(`'${slug}'`), `Migration must reserve slug: ${slug}`);
}
assert.ok(migration.includes('blog_posts'), 'Migration must create blog_posts');
assert.ok(migration.includes('blog_post_translations'), 'Migration must create blog_post_translations');
assert.ok(migration.includes('blog_reserved_slugs'), 'Migration must create blog_reserved_slugs');
assert.ok(migration.includes('save_blog_post'), 'Migration must define save_blog_post RPC');

// 3) serverBlog.ts has key validations
const serverBlog = read('serverBlog.ts');
assert.ok(serverBlog.includes('isRetiredBlogSlug'), 'serverBlog must check retired slugs');
assert.ok(serverBlog.includes('published'), 'serverBlog must handle published status');
assert.ok(serverBlog.includes('draft'), 'serverBlog must handle draft status');
assert.ok(serverBlog.includes('getPublicBlogPostBySlug'), 'serverBlog must export getPublicBlogPostBySlug');

// 4) serverBlogValidation.ts sanitizes
const validation = read('serverBlogValidation.ts');
assert.ok(validation.includes('sanitizeHtml'), 'Validation must use sanitize-html');
assert.ok(validation.includes('sanitizeBlogContent'), 'Validation must sanitize blog content');

// 5) server.ts has blog routes
const serverSource = read('server.ts');
assert.ok(serverSource.includes('/api/blog/posts'), 'server must expose public blog posts API');
assert.ok(serverSource.includes('/api/blog/posts/:slug'), 'server must expose public blog post by slug API');
assert.ok(serverSource.includes('/api/admin/blog/posts'), 'server must expose admin blog posts API');
assert.ok(serverSource.includes('/api/admin/blog/upload'), 'server must expose admin blog upload API');
assert.ok(serverSource.includes('/sitemap.xml'), 'server must handle sitemap.xml');
assert.ok(serverSource.includes('getPublishedBlogSitemapEntries'), 'server must use published blog entries for sitemap');
assert.ok(serverSource.includes("app.get('/api/blog-page'"), 'server must have blog page SEO route');
assert.ok(serverSource.includes("app.get('/blog/:slug'"), 'server must handle blog slug routes');

// 6) vercel.json rewrites
const vercel = JSON.parse(read('vercel.json'));
const rewriteSources = vercel.rewrites.map((r: any) => r.source);
assert.ok(rewriteSources.includes('/sitemap.xml'), 'vercel must rewrite /sitemap.xml');
assert.ok(rewriteSources.includes('/blog/:slug'), 'vercel must rewrite /blog/:slug');
const includeFiles = vercel.functions?.['api/**/*.ts']?.includeFiles;
const includesServerBundle =
  (typeof includeFiles === 'string' && includeFiles.includes('server.cjs')) ||
  (Array.isArray(includeFiles) && includeFiles.some((entry: string) => entry.includes('server.cjs')));
assert.ok(includesServerBundle, 'vercel must include dist/server.cjs in function files');

// 7) package.json has test:blog
const pkg = JSON.parse(read('package.json'));
assert.ok(pkg.scripts['test:blog'], 'package.json must have test:blog script');

// 8) Protected mobile files unchanged from origin/main
const protectedFiles = [
  'src/pages/AdminDashboardMobile.tsx',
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
assert.equal(changedProtected, '', `Protected files changed from origin/main:\n${changedProtected}`);

// 9) AdminDashboard has Blog tab
const adminDash = read('src/pages/AdminDashboard.tsx');
assert.ok(adminDash.includes("activeTab === 'blog'"), 'AdminDashboard must have blog tab');
assert.ok(adminDash.includes('AdminBlogPanel'), 'AdminDashboard must render AdminBlogPanel');

// 10) Server bundle must not require ESM-only packages at runtime
assert.ok(
  fs.existsSync(path.join(packageRoot, 'scripts/build-server.mjs')),
  'scripts/build-server.mjs must exist',
);
assert.ok(
  pkg.scripts.build.includes('scripts/build-server.mjs'),
  'npm run build must use scripts/build-server.mjs',
);

const bundlePath = path.join(packageRoot, 'dist/server.cjs');
assert.ok(fs.existsSync(bundlePath), 'dist/server.cjs not found. Run npm run build before npm run test:blog.');

const bundle = fs.readFileSync(bundlePath, 'utf8');
assert.equal(/require\(["']sanitize-html["']\)/.test(bundle), false, 'dist/server.cjs must not require sanitize-html externally');
assert.equal(/require\(["']htmlparser2["']\)/.test(bundle), false, 'dist/server.cjs must not require htmlparser2 externally');

let childOutput = '';
try {
  childOutput = execFileSync(
    process.execPath,
    ['--no-experimental-require-module', path.join(packageRoot, 'scripts/check-server-bundle.mjs')],
    {
      cwd: packageRoot,
      env: {
        ...process.env,
        DOTENV_CONFIG_PATH: path.join(os.tmpdir(), 'ccjaouhara-blog-bundle-test.env'),
        NODE_ENV: 'test',
        NODE_OPTIONS: '',
        VERCEL: '1',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    },
  );
} catch (error: any) {
  const stderr = error?.stderr ? String(error.stderr) : '';
  assert.fail(`dist/server.cjs failed without require(esm): ${stderr || error?.message || error}`);
}
assert.ok(childOutput.includes('server-bundle-runtime-ok'), 'dist/server.cjs must load and serve APIs with require(esm) disabled');

console.log('Blog Manager regression tests passed.');
