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
}, 10_000).unref();
