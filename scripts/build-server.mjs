import { build } from 'esbuild';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Vercel Functions can run the CommonJS server bundle on a Node runtime where
// require() of an ES module is unavailable. sanitize-html is CommonJS but its
// htmlparser2 dependency is ESM-only, so leaving sanitize-html external makes
// the serverless invocation fail with ERR_REQUIRE_ESM.
//
// Keep every other package external (native modules, Supabase, Express, etc.)
// and bundle only sanitize-html plus the ESM parser tree it loads at runtime.
// This keeps the bundle small while removing the runtime require() of ESM.

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const bundledPackages = [
  'sanitize-html',
  'htmlparser2',
  'domhandler',
  'domutils',
  'dom-serializer',
  'domelementtype',
  'entities',
];

const bundlePackageFilter = new RegExp(`^(${bundledPackages.join('|')})(/.*)?$`);

await build({
  absWorkingDir: packageRoot,
  entryPoints: ['server.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  sourcemap: true,
  outfile: path.join(packageRoot, 'dist', 'server.cjs'),
  logLevel: 'info',
  plugins: [
    {
      name: 'bundle-blog-sanitizer',
      setup(build) {
        build.onResolve({ filter: bundlePackageFilter }, (args) => {
          try {
            return { path: require.resolve(args.path, { paths: [packageRoot] }) };
          } catch (error) {
            throw new Error(
              `Cannot bundle ${args.path} for the server build: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        });
      },
    },
  ],
});
