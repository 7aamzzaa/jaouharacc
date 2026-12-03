import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This script must run the built CJS server bundle under the same condition
// that breaks on Vercel: require() of ES modules disabled. It also starts the
// Express app on an ephemeral port (never 3000) to prove the bundled server
// still loads its other API routes.

process.env.DOTENV_CONFIG_PATH = path.join(os.tmpdir(), 'ccjaouhara-bundle-runtime-test.env');
process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.ADMIN_PASSWORD = 'test-admin-password';
process.env.ADMIN_SESSION_SECRET = 'test-session-secret-not-from-env-file';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = path.join(packageRoot, 'dist', 'server.cjs');

if (!fs.existsSync(bundlePath)) {
  console.error('dist/server.cjs not found. Run npm run build first.');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const loaded = require(bundlePath);
const app = loaded.default ?? loaded.app ?? loaded;
assert.equal(typeof app, 'function', 'server bundle must export an Express app');

function request(port, requestPath) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        agent: false,
        headers: { Connection: 'close' },
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      },
    );
    req.setTimeout(5000, () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
  });
}

const server = app.listen(0, async () => {
  let exitCode = 0;
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object', 'server must listen on an ephemeral port');

    const products = await request(address.port, '/api/products');
    assert.equal(products.status, 200, 'GET /api/products must remain functional');

    const blog = await request(address.port, '/api/blog/posts');
    assert.equal(blog.status, 503, 'blog must return 503, not a false 404/200, when Supabase is unavailable in serverless');
    assert.equal(JSON.parse(blog.body).code, 'local_storage_unavailable');

    const publishedSlugs = [
      'bagues-femme-maroc-guide',
      'boucles-oreilles-femme-maroc-guide',
      'bracelets-cheville-femme-maroc',
      'bracelets-femme-maroc',
      'colliers-femme-maroc-guide',
      'parures-bijoux-femme-maroc',
    ];
    const retiredSlugs = [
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

    // Vercel rewrites /blog/:slug to this API route, so it must return the
    // fully populated HTML document for a published article.
    const article = await request(address.port, '/api/blog-page?slug=bracelets-femme-maroc');
    assert.equal(article.status, 200, 'published article must return HTTP 200');
    assert.ok(
      article.body.includes('<title>Bracelets femme au Maroc : guide de style | CCJAOUHARA</title>'),
      'published article must use the owner-supplied SEO title',
    );
    assert.ok(
      article.body.includes('<link rel="canonical" href="https://www.ccjaouhara.com/blog/bracelets-femme-maroc" />'),
      'published article must expose its canonical URL',
    );
    assert.ok(
      article.body.includes('<meta name="description" content="Découvrez les bracelets pour femme au Maroc'),
      'published article must expose the supplied meta description',
    );
    assert.ok(
      article.body.includes('<meta property="og:image" content="https://www.ccjaouhara.com/images/blog/bracelets/bracelets-femme-maroc.webp" />'),
      'published article must expose an absolute OG image',
    );
    assert.ok(article.body.includes('<meta name="twitter:card" content="summary_large_image" />'), 'Twitter card metadata missing');
    assert.ok(article.body.includes('"@type":"BlogPosting"'), 'BlogPosting JSON-LD missing');
    assert.ok(article.body.includes('"inLanguage":"fr"'), 'BlogPosting must declare French');

    for (const slug of publishedSlugs) {
      const response = await request(address.port, `/api/blog-page?slug=${slug}`);
      assert.equal(response.status, 200, `published slug must return HTTP 200: ${slug}`);
    }

    for (const slug of retiredSlugs) {
      const response = await request(address.port, `/api/blog-page?slug=${slug}`);
      assert.equal(response.status, 404, `retired slug must return HTTP 404: ${slug}`);
    }
    const unknown = await request(address.port, '/api/blog-page?slug=not-a-real-article');
    assert.equal(unknown.status, 404, 'unknown slug must return HTTP 404');

    // Vercel's top-level /blog/:slug rewrite selects this function but leaves
    // the original path on the request. Simulate that exact serverless request
    // against the built bundle, not the local-only /blog/:slug route in start().
    const rewrittenArticle = await request(address.port, '/blog/bracelets-femme-maroc');
    assert.equal(rewrittenArticle.status, 200, 'GET /blog/:slug must return HTTP 200 in the Vercel function runtime');
    assert.ok(
      rewrittenArticle.body.includes('<link rel="canonical" href="https://www.ccjaouhara.com/blog/bracelets-femme-maroc" />'),
      'GET /blog/:slug must preserve the article canonical URL',
    );
    assert.ok(
      rewrittenArticle.body.includes('<title>Bracelets femme au Maroc : guide de style | CCJAOUHARA</title>'),
      'GET /blog/:slug must preserve the owner-supplied SEO title',
    );

    for (const slug of publishedSlugs) {
      const response = await request(address.port, `/blog/${slug}`);
      assert.equal(response.status, 200, `published article URL must return HTTP 200: /blog/${slug}`);
    }
    for (const slug of retiredSlugs) {
      const response = await request(address.port, `/blog/${slug}`);
      assert.equal(response.status, 404, `retired article URL must return HTTP 404: /blog/${slug}`);
    }
    const unknownArticle = await request(address.port, '/blog/not-a-real-article');
    assert.equal(unknownArticle.status, 404, 'unknown article URL must return HTTP 404');

    const sitemap = await request(address.port, '/sitemap.xml');
    assert.equal(sitemap.status, 200, 'sitemap must return HTTP 200');
    assert.ok(sitemap.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'sitemap must be XML');
    for (const slug of publishedSlugs) {
      assert.ok(
        sitemap.body.includes(`<loc>https://www.ccjaouhara.com/blog/${slug}</loc>`),
        `sitemap must include published article: ${slug}`,
      );
    }
    for (const slug of retiredSlugs) {
      assert.equal(
        sitemap.body.includes(`/blog/${slug}`),
        false,
        `sitemap must exclude retired article: ${slug}`,
      );
    }

    console.log('server-bundle-runtime-ok');
  } catch (error) {
    exitCode = 1;
    console.error('server-bundle-runtime-failed', error);
  } finally {
    server.close(() => process.exit(exitCode));
  }
});

setTimeout(() => {
  console.error('server-bundle-runtime-timeout');
  process.exit(1);
}, 30_000).unref();
