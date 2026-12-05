// Build the app with the fake classroom backend into /tmp/fianchetto-test (for Playwright tests).
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
rmSync('/tmp/fianchetto-test', { recursive: true, force: true });
cpSync('dist', '/tmp/fianchetto-test', { recursive: true });
rmSync('/tmp/fianchetto-test/sw.js');
await build({
  entryPoints: { app: 'src/main.js' }, bundle: true, format: 'esm', splitting: true, outdir: '/tmp/fianchetto-test', chunkNames: 'chunks/[name]-[hash]', loader: { '.css': 'css' },
  plugins: [{ name: 'fake', setup(b) { b.onResolve({ filter: /\/cloud\.js$/ }, () => ({ path: resolve('test/ui/fake-cloud.js') })); } }],
});
console.log('test build ready');
