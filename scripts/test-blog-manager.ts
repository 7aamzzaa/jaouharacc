import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticBlogArticles, staticBlogSlugs } from '../src/data/staticBlogArticles';
import { isRetiredBlogSlug } from '../src/blog/constants';
import {
  BLOG_SITE_URL,
  buildBlogPostingSchema,
  buildBlogSitemapUrls,
  escapeXml,
} from '../src/blog/seo';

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

// 5) server.ts has static blog routes
const serverSource = read('server.ts');
// Static blog: routes serve static content instead of DB queries
assert.ok(serverSource.includes('staticBlogArticles'), 'server must import static blog articles');
assert.ok(serverSource.includes('injectBlogSeo'), 'server must use injectBlogSeo for SEO metadata');
assert.ok(serverSource.includes('/sitemap.xml'), 'server must handle sitemap.xml');
// /blog/:slug route serves static articles (see vercel.json rewrite)
assert.ok(serverSource.includes("app.get('/blog/:slug'"), 'server must handle blog slug routes');
// Vercel selects the function via rewrite but keeps the original /blog/:slug path,
// so the handler must also be registered outside the local-only start() function.
assert.ok(serverSource.includes('const isVercelRuntime'), 'server must detect the Vercel function runtime');
assert.ok(serverSource.includes('if (isVercelRuntime)'), 'server must register the Vercel blog route outside start()');
// /api/blog-page serves static blog posts with SEO injection
assert.ok(serverSource.includes("app.get('/api/blog-page'"), 'server must have blog page SEO route');
// Sitemap includes the six owner articles and still generates product/static paths
assert.ok(serverSource.includes('staticPaths'), 'server must generate static sitemap paths');
assert.ok(serverSource.includes('buildBlogSitemapUrls'), 'server must add the six blog URLs to the sitemap');
assert.ok(serverSource.includes('escapeXml'), 'server must XML-escape sitemap URLs');
// Blog public posts route: returns 503 when Supabase is unavailable (serverless-friendly)
assert.ok(serverSource.includes('/api/blog/posts'), 'server must expose /api/blog/posts (returns 503 when Supabase unavailable)');
assert.ok(!serverSource.includes('/api/blog/posts/:slug'), 'public /api/blog/posts/:slug must remain removed (no slug variant)');
assert.ok(!serverSource.includes('/api/admin/blog/posts'), 'public /api/admin/blog/posts must be removed (static blog)');
assert.ok(!serverSource.includes('/api/admin/blog/upload'), 'public /api/admin/blog/upload must be removed (static blog)');

// 6) vercel.json rewrites
const vercel = JSON.parse(read('vercel.json'));
const rewriteSources = vercel.rewrites.map((r: any) => r.source);
assert.ok(rewriteSources.includes('/sitemap.xml'), 'vercel must rewrite /sitemap.xml');
assert.ok(rewriteSources.includes('/blog/:slug'), 'vercel must rewrite /blog/:slug');
const blogRewrite = vercel.rewrites.find((r: any) => r.source === '/blog/:slug');
assert.equal(blogRewrite.destination, '/api/blog-page?slug=:slug', 'vercel must preserve the slug query parameter when rewriting /blog/:slug');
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

// 9) AdminBlog removed from Dashboard (restored original five sections)
const adminDash = read('src/pages/AdminDashboard.tsx');
assert.ok(!adminDash.includes("activeTab === 'blog'"), 'AdminDashboard must not have blog tab');
assert.ok(!adminDash.includes('AdminBlogPanel'), 'AdminDashboard must not render AdminBlogPanel');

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

// 11) The six owner-authored articles, in source order
const expectedArticles = [
  {
    slug: 'bagues-femme-maroc-guide',
    id: 'CCJ-BLOG-002',
    title: 'Bagues femme au Maroc : trouvez le modèle qui révèle votre personnalité',
    seoTitle: 'Bagues femme au Maroc : guide des tailles et styles | CCJAOUHARA',
    metaDescription: 'Découvrez comment choisir vos bagues pour femme au Maroc : guide des tailles, formes, styles et associations de bijoux avec CCJAOUHARA.',
    categoryKey: 'rings',
    categoryLabel: 'Bagues',
    h2Count: 12,
    phrases: ['Les différents types de bagues pour femme', 'mille façons de briller'],
  },
  {
    slug: 'boucles-oreilles-femme-maroc-guide',
    id: 'CCJ-BLOG-003',
    title: 'Boucles d’oreilles femme au Maroc : sublimez votre visage avec les bons bijoux',
    seoTitle: 'Boucles d’oreilles femme au Maroc : guide de style',
    metaDescription: 'Découvrez quelles boucles d’oreilles choisir selon votre visage, votre coiffure et votre style au Maroc. Créoles, puces et modèles pendants.',
    categoryKey: 'earrings',
    categoryLabel: 'Boucles d’oreilles',
    h2Count: 11,
    phrases: ['Les différents types de boucles', 'une expression de soi'],
  },
  {
    slug: 'bracelets-cheville-femme-maroc',
    id: 'CCJ-BLOG-004',
    title: 'Bracelets de cheville femme au Maroc : le guide pour sublimer vos chevilles',
    seoTitle: 'Bracelets de cheville au Maroc : guide et conseils',
    metaDescription: 'Découvrez comment choisir votre bracelet de cheville au Maroc : styles, tailles, chevillères dorées et conseils pour les assortir à vos chaussures.',
    categoryKey: 'anklets',
    categoryLabel: 'Bracelets de cheville',
    h2Count: 12,
    phrases: ['Les différents styles de bracelets de cheville', 'accompagne chacun de vos pas'],
  },
  {
    slug: 'bracelets-femme-maroc',
    id: 'CCJ-BLOG-001',
    title: 'Bracelets femme au Maroc : styles, élégance et conseils pour bien choisir',
    seoTitle: 'Bracelets femme au Maroc : guide de style | CCJAOUHARA',
    metaDescription: 'Découvrez les bracelets pour femme au Maroc : joncs, manchettes et acier inoxydable. Conseils de taille, de style et d’entretien avec CCJAOUHARA.',
    categoryKey: 'bracelets',
    categoryLabel: 'Bracelets',
    h2Count: 10,
    phrases: ['Les différents styles de bracelets pour femme', 'se révèle dans les détails'],
  },
  {
    slug: 'colliers-femme-maroc-guide',
    id: 'CCJ-BLOG-005',
    title: 'Colliers femme au Maroc : comment choisir le bijou qui sublime votre décolleté ?',
    seoTitle: 'Colliers femme au Maroc : guide des styles et longueurs',
    metaDescription: 'Découvrez comment choisir votre collier au Maroc : longueurs, pendentifs, décolletés et superposition de chaînes. Le guide style CCJAOUHARA.',
    categoryKey: 'necklaces',
    categoryLabel: 'Colliers',
    h2Count: 12,
    phrases: ['Les différents styles de colliers pour femme', 'racontent votre histoire'],
  },
  {
    slug: 'parures-bijoux-femme-maroc',
    id: 'CCJ-BLOG-006',
    title: 'Parures de bijoux femme au Maroc : l’art de composer une élégance harmonieuse',
    seoTitle: 'Parures de bijoux au Maroc : guide de style et mariage',
    metaDescription: 'Découvrez comment choisir une parure de bijoux au Maroc, assortir vos accessoires à un caftan et créer des ensembles élégants avec CCJAOUHARA.',
    categoryKey: 'jewelry_sets',
    categoryLabel: 'Parures',
    h2Count: 13,
    phrases: ['Qu’est-ce qu’une parure de bijoux', 'la beauté de l’ensemble'],
  },
];

assert.deepEqual(staticBlogSlugs, expectedArticles.map((article) => article.slug), 'static blog must expose exactly the six owner slugs in source order');
assert.equal(Object.keys(staticBlogArticles).length, 6, 'static blog must contain exactly six articles');

const referencedImages = new Set<string>();
for (const expected of expectedArticles) {
  const article = staticBlogArticles[expected.slug];
  assert.ok(article, `missing static article: ${expected.slug}`);
  assert.equal(article.id, expected.id, `${expected.slug}: id must match the archive`);
  assert.equal(article.title, expected.title, `${expected.slug}: visible H1/title must match the archive`);
  assert.equal(article.seoTitle, expected.seoTitle, `${expected.slug}: SEO title must match the archive`);
  assert.equal(article.metaDescription, expected.metaDescription, `${expected.slug}: meta description must match the archive`);
  assert.equal(article.categoryKey, expected.categoryKey, `${expected.slug}: category key mismatch`);
  assert.equal(article.categoryLabel, expected.categoryLabel, `${expected.slug}: category label mismatch`);
  assert.equal(article.author, 'CCJAOUHARA', `${expected.slug}: author must not be invented`);
  assert.deepEqual(article.availableLocales, ['fr'], `${expected.slug}: only the supplied French locale is available`);
  assert.equal(article.publishedAt, '', `${expected.slug}: no publication date was supplied by the owner`);
  assert.equal(article.updatedAt, '', `${expected.slug}: no update date was supplied by the owner`);
  assert.ok((article.readingMinutes ?? 0) >= 1, `${expected.slug}: reading time must be derived from the article`);
  assert.ok(article.contentHtml.length > 5000, `${expected.slug}: article body looks incomplete`);
  assert.ok(article.coverImageUrl.startsWith(`/images/blog/${expected.categoryKey}/`), `${expected.slug}: cover must use the blog asset path`);

  const h2Count = (article.contentHtml.match(/<h2[\s>]/gi) || []).length;
  assert.equal(h2Count, expected.h2Count, `${expected.slug}: original H2 count changed`);
  for (const phrase of expected.phrases) {
    assert.ok(article.contentHtml.includes(phrase), `${expected.slug}: missing original article text: ${phrase}`);
  }

  assert.equal(/\bsrc="images\//.test(article.contentHtml), false, `${expected.slug}: image paths must be absolute public paths`);
  const contentImages = [...article.contentHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map((match) => match[1]);
  assert.equal(contentImages.length, 4, `${expected.slug}: four in-body images expected after the cover`);

  const imageSources = [article.coverImageUrl, ...contentImages];
  assert.equal(imageSources.length, 5, `${expected.slug}: five images expected in total`);
  for (const src of imageSources) {
    assert.ok(src.startsWith('/images/blog/'), `${expected.slug}: unexpected image path ${src}`);
    referencedImages.add(src);
    const imageFile = path.join(packageRoot, 'public', ...src.split('/').filter(Boolean));
    assert.ok(fs.existsSync(imageFile), `${expected.slug}: missing image file ${src}`);
    const bytes = fs.readFileSync(imageFile);
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RIFF', `${src}: not a WebP RIFF file`);
    assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP', `${src}: not a WebP file`);
  }
}

assert.equal(referencedImages.size, 30, 'the six articles must reference exactly 30 unique images');

const fabricatedMarkers = [
  'Longurs recommand',
  'Choisir une bague au Maroc demande',
  '15 modèles illustrés',
  '<!doctype html>',
  '<style>',
  '<h1',
  '<article',
];
for (const article of Object.values(staticBlogArticles)) {
  for (const marker of fabricatedMarkers) {
    assert.equal(article.contentHtml.includes(marker), false, `${article.slug} must not contain fabricated or legacy markup: ${marker}`);
  }
}

// 12) SEO helpers drive the sitemap and BlogPosting JSON-LD
const sitemapUrls = buildBlogSitemapUrls(staticBlogArticles);
assert.deepEqual(
  sitemapUrls,
  expectedArticles.map((article) => `${BLOG_SITE_URL}/blog/${article.slug}`),
  'sitemap must contain the six article URLs under the production domain',
);
assert.equal(escapeXml(`a&b<c>d"e'f`), 'a&amp;b&lt;c&gt;d&quot;e&apos;f', 'sitemap XML values must be escaped');

const schemaArticle = staticBlogArticles['bracelets-femme-maroc'];
const schema = buildBlogPostingSchema(schemaArticle);
assert.equal(schema['@type'], 'BlogPosting', 'BlogPosting schema type missing');
assert.equal(schema.headline, schemaArticle.title, 'BlogPosting headline must use the original H1');
assert.equal(schema.description, schemaArticle.metaDescription, 'BlogPosting description must use the supplied meta description');
assert.equal(schema.inLanguage, 'fr', 'BlogPosting must declare French');
assert.equal(schema.url, `${BLOG_SITE_URL}/blog/bracelets-femme-maroc`, 'BlogPosting URL must be the article canonical');
assert.deepEqual(schema.image, [`${BLOG_SITE_URL}/images/blog/bracelets/bracelets-femme-maroc.webp`], 'BlogPosting image must be absolute');
assert.equal((schema.author as any).name, 'CCJAOUHARA', 'BlogPosting author must be CCJAOUHARA');
assert.equal((schema.publisher as any).name, 'CCJAOUHARA', 'BlogPosting publisher must be CCJAOUHARA');
assert.equal('datePublished' in schema, false, 'no publication date may be invented');
assert.equal('dateModified' in schema, false, 'no modification date may be invented');

// 13) Retired legacy slugs stay excluded and never resolve to an article
for (const slug of reservedSlugs) {
  assert.equal(isRetiredBlogSlug(slug), true, `retired slug not recognised: ${slug}`);
  assert.equal(staticBlogArticles[slug], undefined, `retired slug must not resolve: ${slug}`);
}
for (const article of expectedArticles) {
  assert.equal(isRetiredBlogSlug(article.slug), false, `published slug must not be retired: ${article.slug}`);
}

// 14) The owner archive is not imported at runtime and is not committed
assert.ok(
  read('.gitignore').split(/\r?\n/).includes('blog-source/'),
  '.gitignore must exclude the owner archive',
);
for (const file of ['src/data/staticBlogArticles.ts', 'src/pages/Blog.tsx', 'src/pages/BlogArticle.tsx', 'server.ts', 'src/blog/seo.ts']) {
  const source = read(file);
  assert.equal(/from\s+['"][^'"]*blog-source/.test(source), false, `${file} must not import blog-source`);
  assert.equal(/require\(\s*['"][^'"]*blog-source/.test(source), false, `${file} must not require blog-source`);
}

// 15) Server injects the supplied metadata and JSON-LD into the head
assert.ok(serverSource.includes('injectHeadBlock'), 'server must insert metadata tags when the base HTML lacks them');
assert.ok(serverSource.includes('buildBlogPostingSchema'), 'server must emit BlogPosting JSON-LD');
assert.ok(serverSource.includes('twitter:card'), 'server must emit Twitter card metadata');
assert.ok(serverSource.includes('seoTitle'), 'server must use the supplied SEO title');

console.log('Blog Manager regression tests passed.');
