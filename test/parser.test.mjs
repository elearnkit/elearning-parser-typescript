import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parsePackage, parsePackageJson, parseZip } from '../dist/index.js';
import { parsePath, parsePathJson } from '../dist/node.js';
import { directoryFiles } from '../scripts/runtime-directory.mjs';
import { course, manifest, zip } from './package.mjs';

test('the same package gives identical metadata for Blob, bytes, ArrayBuffer and map', async () => {
  const bytes = await zip(course);
  const result = parsePackage(course);
  assert.equal(result.title, 'Plumes & pétales');
  assert.equal(result.description, 'Identify a sparrow');
  assert.deepEqual(result.details.masteryScores, { intro: 75 });
  for (const input of [new Blob([bytes]), bytes, Uint8Array.from(bytes).buffer]) {
    assert.deepEqual(await parseZip(input), result);
  }
});

test('Node accepts ZIP paths and directories and propagates file errors', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'elearnkit-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const archive = join(folder, 'course.zip');
  const files = new Map([['imsmanifest.xml', manifest]]);
  await writeFile(archive, await zip(files));
  await writeFile(join(folder, 'imsmanifest.xml'), manifest);
  assert.deepEqual(await parsePath(folder), parsePackage(files));
  assert.deepEqual(await parsePath(archive), parsePackage(files));
  await assert.rejects(() => parsePath(join(folder, 'missing.zip')), { code: 'ENOENT' });
});

test('defaults to the earlier usable launch while retaining multiple diagnostics', () => {
  const modified = manifest.replace('</organization>', `
    <item identifier="two" identifierref="bad"/>
    <item identifier="three" identifierref="bad"/>
  </organization>`).replace('</resources>', '<resource identifier="unused"/></resources>');
  const result = parsePackage(new Map([['imsmanifest.xml', modified]]));
  assert.equal(result.launchUrl, 'birds.html?x=1&y=2');
  assert.deepEqual(result.errors, ['SCORM12_MISSING_RESOURCE_REF', 'SCORM12_MISSING_RESOURCE_REF']);
  assert.deepEqual(result.warnings, ['ORPHANED_RESOURCE']);
});

test('classifies a restrictive control and keeps the explicit fourth edition threshold', () => {
  const xml = manifest.replace('1.2</schemaversion>', '2004 4th Edition</schemaversion>')
    .replace('</item>', `
      <adlcp:completionThreshold minProgressMeasure="0.7" progressWeight="0.1" completedByMeasure="true"/>
      <sequencing><controlMode choice="false"/></sequencing>
    </item>`);
  const result = parsePackage(new Map([['imsmanifest.xml', xml]]));
  assert.equal(result.edition, 'SCORM_2004_4TH_EDITION');
  assert.equal(result.details.sequencingLevel, 'FULL');
  assert.deepEqual(result.details.completionThresholds.intro,
    { completedByMeasure: true, minProgressMeasure: 0.7, progressWeight: 0.1 });
});

test('cmi5 preserves AU order through blocks and keeps a zero score', () => {
  const result = parsePackage(new Map([['cmi5.xml', `
    <courseStructure><course id="garden"><title><langstring>Garden</langstring></title></course>
      <block><au id="leaf" masteryScore="0"><url>leaf.html</url></au></block>
      <au id="stem"><url>stem.html</url></au>
    </courseStructure>`]]));
  assert.equal(result.launchUrl, 'leaf.html');
  assert.deepEqual(result.details.unitIds, ['leaf', 'stem']);
  assert.deepEqual(result.details.masteryScores, { leaf: 0 });
});

test('Tin Can keeps the first name with the last translation for a repeated language', () => {
  const result = parsePackage(new Map([['tincan.xml', `
    <tincan><activities><activity id="garden" type="lesson">
      <name lang="fr">Fleurs</name><name lang="fr">Plantes</name>
      <launch>lesson.html</launch></activity></activities></tincan>`]]));
  assert.equal(result.title, 'Fleurs');
  assert.deepEqual(result.details.localizedNames, { fr: 'Plantes' });
});

test('distinguishes unrecognized packages from damaged ZIPs and malformed course XML', async () => {
  assert.equal((await parseZip(await zip(new Map([['readme.txt', 'Hi']])))).error, 'DETECTION');
  assert.equal((await parseZip(new Uint8Array([1, 2, 3]))).error, 'PARSE');
  assert.equal(parsePackage(new Map([['cmi5.xml', '<course>']])).error, 'PARSE');
  assert.equal(parsePackage(new Map([['imsmanifest.xml', '<manifest>']])).error, 'DETECTION');
});

test('directory metadata needs the intermediate directory in a parent reference', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'elearnkit-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const xml = manifest.replace('<adlcp:location>metadata/lesson.xml</adlcp:location>', '')
    .replace('/>\n  </resources>', '><file href="birds.html"><Metadata LOCATION="sub/../lom.xml"/>' +
      '</file></resource></resources>');
  await writeFile(join(folder, 'imsmanifest.xml'), xml);
  await writeFile(join(folder, 'lom.xml'), course.get('metadata/lesson.xml'));
  const portable = async () => parsePackageJson(new Map(await directoryFiles(folder)), folder);
  assert.doesNotMatch(await parsePathJson(folder), /Identify a sparrow/);
  assert.equal(await portable(), await parsePathJson(folder));
  await mkdir(join(folder, 'sub'));
  assert.match(await parsePathJson(folder), /Identify a sparrow/);
  assert.equal(await portable(), await parsePathJson(folder));
});
