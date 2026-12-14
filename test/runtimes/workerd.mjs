import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { course, zip } from '../package.mjs';

const bundle = await build({
  entryPoints: ['test/runtimes/worker.mjs'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
});
const worker = new Miniflare({
  telemetry: { enabled: false },
  workers: [{
    config: {
      name: 'parser',
      compatibilityDate: '2026-01-01',
      manifest: {
        mainModule: 'parser.mjs',
        modules: { 'parser.mjs': { type: 'esm', contents: bundle.outputFiles[0].text } },
      },
    },
  }],
});
try {
  const result = await worker.dispatchFetch('http://parser.local/', {
    method: 'POST',
    body: await zip(course),
  });
  assert.equal(await result.text(), 'ok');
  console.log('Cloudflare Workers checks passed locally without nodejs_compat.');
} finally {
  await worker.dispose();
}
