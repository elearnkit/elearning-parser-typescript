import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parsePackage, parseZip } from '../dist/index.js';
import { parsePath } from '../dist/node.js';
import { directoryFiles } from '../scripts/runtime-directory.mjs';
import { course, manifest, zip } from './package.mjs';

test('portable fixture inputs match Node and ZIP metadata filtering', async t => {
  const root = await mkdtemp(join(tmpdir(), 'parser-inputs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = new Map([
    ['imsmanifest.xml', manifest.replace('lesson.xml', 'lesson.txt')],
    ['metadata/lesson.txt', course.get('metadata/lesson.xml')],
    ['xAPI.js', 'marker body'],
    ['sendStatement.js', 'marker body'],
    ['birds.html', 'course content'],
  ]);
  await mkdir(join(root, 'metadata'));
  for (const [path, text] of files) await writeFile(join(root, path), text);
  const entries = new Map(await directoryFiles(root));
  assert.deepEqual(entries, new Map([
    ['imsmanifest.xml', files.get('imsmanifest.xml')],
    ['xAPI.js', ''],
    ['sendStatement.js', ''],
  ]));
  const result = parsePackage(entries);
  assert.equal(result.title, 'Plumes & pétales');
  assert.equal(result.description, null);
  assert.equal(result.xapiEnabled, true);
  assert.deepEqual(result, await parsePath(root));
  assert.deepEqual(result, await parseZip(await zip(files)));
});
