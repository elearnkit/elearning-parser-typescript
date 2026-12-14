import assert from 'node:assert/strict';
import { localWorker } from './local-worker.mjs';
import { course, zip } from '../package.mjs';

const worker = await localWorker('test/runtimes/worker.mjs');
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
