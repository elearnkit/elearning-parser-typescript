import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

test('npm and JSR expose matching package metadata and entry points', async () => {
  const npm = JSON.parse(await readFile('package.json', 'utf8'));
  const jsr = JSON.parse(await readFile('deno.json', 'utf8'));
  for (const field of ['name', 'version', 'license']) assert.equal(npm[field], jsr[field]);
  assert.deepEqual(jsr.imports, Object.fromEntries(Object.entries(npm.dependencies)
    .map(([name, version]) => [name, 'npm:' + name + '@' + version])));
  assert.deepEqual(Object.keys(npm.exports).sort(), Object.keys(jsr.exports).sort());
  for (const [key, source] of Object.entries(jsr.exports)) {
    const stem = source.replace('./src/', './dist/').replace(/\.ts$/, '');
    assert.deepEqual(npm.exports[key], { types: stem + '.d.ts', import: stem + '.js' });
  }
});

test('core has no storage, archive or runtime dependencies', async () => {
  const { metafile } = await build({
    entryPoints: ['src/core.ts'],
    bundle: true,
    platform: 'neutral',
    packages: 'external',
    metafile: true,
    write: false,
  });
  for (const path of Object.keys(metafile.inputs)) {
    assert.doesNotMatch(path, /\/(node|zip|remote|entries)\.ts$/);
  }
  for (const output of Object.values(metafile.outputs)) {
    for (const dependency of output.imports) assert.equal(dependency.path, 'saxes');
  }
});
