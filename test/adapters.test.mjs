import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as root from '@elearnkit/elearning-parser';
import { parsePackage } from '@elearnkit/elearning-parser/core';
import { parseZip } from '@elearnkit/elearning-parser/zip';
import { parseRemote, parseRemoteZip } from '@elearnkit/elearning-parser/remote';
import { course, manifest, zip } from './package.mjs';

test('portable entry point exposes the same core, ZIP and storage functions', () => {
  assert.equal(root.parsePackage, parsePackage);
  assert.equal(root.parseZip, parseZip);
  assert.equal(root.parseRemote, parseRemote);
  assert.equal(root.parseRemoteZip, parseRemoteZip);
  assert.equal('parsePath' in root, false);
});

test('storage reads listed metadata only, including nested LOM and presence-only markers', async () => {
  const requested = [];
  const files = new Map(course).set('sendStatement.js', 'marker');
  const result = await parseRemote({
    async *list() { yield* files.keys(); },
    async read(path) {
      requested.push(path);
      if (path === 'imsmanifest.xml') return new TextEncoder().encode(manifest);
      if (path === 'metadata/lesson.xml') return new Blob([files.get(path)]);
      throw new Error('Unexpected asset read');
    },
  });
  assert.deepEqual(requested, ['imsmanifest.xml', 'metadata/lesson.xml']);
  assert.deepEqual(result, parsePackage(files));
  assert.equal(result.description, 'Identify a sparrow');
  assert.equal(result.xapiEnabled, true);
});

test('storage accepts promised listings, text and ArrayBuffer contents', async () => {
  const result = await parseRemote({
    list: async () => [...course.keys()],
    read: path => path === 'imsmanifest.xml'
      ? manifest
      : new TextEncoder().encode(course.get(path)).buffer,
  });
  assert.deepEqual(result, parsePackage(course));
});

test('storage errors propagate independently from parse and detection failures', async () => {
  const storage = { list: () => ['cmi5.xml'], read: () => '<course>' };
  assert.equal((await parseRemote(storage)).error, 'PARSE');
  assert.equal((await parseRemote({ ...storage, list: () => [] })).error, 'DETECTION');
  const reject = async () => { throw new Error('Unavailable'); };
  await assert.rejects(parseRemote({ ...storage, list: reject }), /Unavailable/);
  await assert.rejects(parseRemote({ ...storage, read: reject }), /Unavailable/);
});

test('storage does not fetch a reference absent from the listing', async () => {
  const result = await parseRemote({
    list: () => ['imsmanifest.xml'],
    read: name => {
      assert.equal(name, 'imsmanifest.xml');
      return manifest;
    },
  });
  assert.equal(result.title, 'Plumes & pétales');
  assert.equal(result.description, null);
});

test('remote ZIP responses preserve metadata, HTTP errors and invalid ZIP outcomes', async () => {
  const response = new Response(await zip(course));
  assert.deepEqual(await parseRemoteZip(response), parsePackage(course));
  assert.ok(response.bodyUsed);
  const missing = new Response('Not found', { status: 404 });
  await assert.rejects(parseRemoteZip(missing), /HTTP 404/);
  assert.equal(missing.bodyUsed, false);
  assert.equal((await parseRemoteZip(new Response('invalid archive'))).error, 'PARSE');
});
