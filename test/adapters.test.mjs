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

test('FileAccess supports streaming, root resolution, batch checks and cancellation', async () => {
  const provider = {
    root: 'bucket/course',
    listFiles: () => [...course.keys(), 'unused.xml'],
    fileExists: name => course.has(name),
    open(name) {
      assert.ok(course.has(name));
      return new Blob([course.get(name)]).stream();
    },
  };
  assert.equal(root.fullPath(provider, 'a'), 'bucket/course/a');
  assert.equal(root.fullPath(provider, '/a'), 'a');
  assert.deepEqual(await root.fileExistsBatch(provider, ['imsmanifest.xml', 'missing']),
    new Map([['imsmanifest.xml', true], ['missing', false]]));
  assert.equal(await root.parseRemoteJson(provider), root.parsePackageJson(course));
  let cancelled = false;
  const oversized = new ReadableStream({
    start(c) { c.enqueue(new Uint8Array(16 * 1024 * 1024 + 1)); },
    cancel() { cancelled = true; },
  });
  assert.equal((await parseRemote({ ...provider, open: () => oversized })).error, 'PARSE');
  assert.ok(cancelled);
});

test('independent detection, metadata, validation and UTF-8 limits', () => {
  const partial = new Map([['cmi5.xml', '<broken'], ['tincan.xml', '']]);
  assert.equal(root.detectModuleType(partial), 'CMI5');
  assert.equal(root.detectModuleType(new Map([['a.au', ''], ['a.crs', '']])), 'AICC');
  assert.equal(root.detectModuleType(new Map()), undefined);
  const full = JSON.parse(root.parsePackageJson(course));
  assert.deepEqual(JSON.parse(root.parseOnlyJson(course)), full.metadata);
  assert.deepEqual(JSON.parse(root.validatePackageJson(course)), full.validation);
  const maxManifestSize = new TextEncoder().encode(manifest).length;
  assert.equal(root.parsePackage(course, { maxManifestSize }).moduleType, 'SCORM_12');
  assert.equal(root.parsePackage(course, { maxManifestSize: maxManifestSize - 1 }).error, 'PARSE');
  assert.throws(() => root.parsePackage(course, { maxManifestSize: -1 }), RangeError);
});

test('registry resolves priority, ties, replacement, removal and isolation', async () => {
  const r = new root.ParserRegistry();
  const access = {
    root: 'store', listFiles: () => ['cmi5.xml', 'tincan.xml'],
    fileExists: p => p === 'custom',
    open() { throw new Error('unnecessary open'); },
  };
  assert.deepEqual(r.plugins.map(p => p.priority), [100, 90, 80, 40]);
  const first = r.registerDetector('first', 101, async a => await a.fileExists('custom') ? 'CUSTOM' : null);
  const next = r.registerDetector('second', 101, () => 'OTHER');
  const skip = r.registerDetector('skip', 102, () => null);
  assert.equal(await r.detect(access), 'CUSTOM');
  await assert.rejects(r.parseJson(access), root.DetectionError);
  r.registerParser('CUSTOM', () => 'old');
  r.registerParser('CUSTOM', (a, opts) => JSON.stringify([a.root, opts.maxManifestSize]));
  assert.equal(await r.parseJson(access, { maxManifestSize: 42 }), '["store",42]');
  assert.equal(r.unregisterParser('CUSTOM'), true);
  assert.equal(r.unregisterParser('CUSTOM'), false);
  assert.equal(r.unregisterDetector(first), true);
  assert.equal(r.unregisterDetector(first), false);
  assert.equal(await r.detect(access), 'OTHER');
  r.unregisterDetector(next);
  r.unregisterDetector(skip);
  r.unregisterParser('CMI5');
  await assert.rejects(r.parseJson(access), root.DetectionError);
  r.unregisterDetector(r.plugins[1]);
  assert.equal(await r.detect(access), 'XAPI');
  assert.equal(await new root.ParserRegistry().detect(access), 'CMI5');
  for (const plugin of r.plugins) r.unregisterDetector(plugin);
  await assert.rejects(r.detect(access), root.DetectionError);
  r.registerDetector('broken', 200, () => { throw new Error('provider failure'); });
  await assert.rejects(r.detect(access), /provider failure/);
});

test('cache skips failed, partial and oversized bodies and preserves negative hits', async () => {
  let calls = 0;
  const source = {
    root: 'store', listFiles: () => ['file'], fileExists: () => false,
    open() {
      calls++;
      if (calls === 1) throw new Error('read failed');
      return new Blob(['abc']).stream();
    },
  };
  const cache = new root.CachedFileAccess(source, 2, 3);
  await assert.rejects(cache.open('file'), /read failed/);
  const reader = (await cache.open('file')).getReader();
  await reader.read();
  await reader.cancel();
  const consume = async () => new Response(await cache.open('file')).text();
  assert.equal(await consume(), 'abc');
  assert.equal(await consume(), 'abc');
  assert.equal(calls, 3);
  assert.equal(await cache.fileExists('missing'), false);
  assert.equal(await cache.fileExists('missing'), false);
  assert.equal(cache.statistics.hits, 2);
  await cache.listFiles('');
  assert.equal(cache.statistics.bytes, 0);
  const small = new root.CachedFileAccess(source, 2, 2);
  assert.equal(await new Response(await small.open('file')).text(), 'abc');
  assert.equal(small.statistics.entries, 0);
  const pending = await cache.open('file');
  await cache.clearCaches();
  await new Response(pending).text();
  assert.equal(cache.statistics.entries, 0);
});

test('concurrent detectors share one complete root listing and retry failures', async () => {
  let calls = 0;
  const iterator = (async function* () { yield 'first'; yield 'cmi5.xml'; })();
  const provider = { root: '', listFiles() {
    if (++calls === 1) throw new Error('retry');
    return iterator;
  }};
  const registry = new root.ParserRegistry();
  registry.registerDetector('parallel', 110, async files => {
    await assert.rejects(files.listFiles(''), /retry/);
    const expected = ['first', 'cmi5.xml'];
    assert.deepEqual(await Promise.all([files.listFiles(''), files.listFiles('')]), [expected, expected]);
  });
  assert.equal(await registry.detect(provider), 'CMI5');
  assert.equal(calls, 2);
});

test('registry rejects invalid limits before storage I/O', async () => {
  const registry = new root.ParserRegistry();
  const access = { root: '', listFiles() { assert.fail('unexpected listing'); } };
  for (const maxManifestSize of [NaN, Infinity, -1, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(registry.detect(access, { maxManifestSize }), RangeError);
    await assert.rejects(registry.parseJson(access, { maxManifestSize }), RangeError);
  }
});

test('standalone detection keeps exact XML keys and ignores nested AICC', () => {
  assert.equal(root.detectModuleType(new Map(course).set('IMSMANIFEST.XML', '<broken')), 'SCORM_12');
  for (const key of ['IMSManifest.xml', 'CMI5.XML', 'TinCan.xml']) {
    assert.equal(root.detectModuleType(new Map([[key, manifest]])), undefined);
  }
  assert.equal(root.detectModuleType(new Map([['sub/x.au',''],['sub/x.crs',''],['tincan.xml','']])), 'XAPI');
});

test('storage loads exact external metadata attributes and child paths', async () => {
  for (const path of ['notes.xml', ' notes.xml']) {
    for (const useAttribute of [false, true]) {
      const xml = manifest.replace('<metadata>', useAttribute ? `<metadata location="${path}">` : '<metadata>')
        .replace('<adlcp:location>metadata/lesson.xml</adlcp:location>',
          useAttribute ? '' : `<adlcp:location>${path}</adlcp:location>`);
      const files = new Map([['imsmanifest.xml', xml], [path, course.get('metadata/lesson.xml')]]);
      const expected = root.parsePackageJson(files);
      assert.match(expected, /Identify a sparrow/);
      assert.equal(await root.parseRemoteJson({ list: () => files.keys(), read: p => files.get(p) }), expected);
    }
  }
});

test('file metadata loads mixed-case external references for both SCORM versions', async () => {
  for (const version of ['1.2', '2004 2nd Edition']) {
    for (const meta of [
      '<Metadata><adlcp:Location>lom.xml</adlcp:Location></Metadata>',
      '<METADATA LOCATION="lom.xml"/>',
    ]) {
      const xml = manifest.replace('>1.2<', '>' + version + '<')
        .replace('<adlcp:location>metadata/lesson.xml</adlcp:location>', '')
        .replace('/>\n  </resources>', '><file href="birds.html">' + meta + '</file></resource></resources>');
      const lom = score => '<lom><technical><ScormEnginePackageProperties><behavior>' +
        '<thresholdScoreForCompletion>' + score + '</thresholdScoreForCompletion>' +
        '</behavior></ScormEnginePackageProperties></technical></lom>';
      const files = new Map([['imsmanifest.xml', xml], ['lom.xml', lom('0.2')]]);
      const storage = { list: () => files.keys(), read: p => files.get(p) };
      const expected = root.parsePackageJson(files);
      assert.match(expected, /"thresholdScoreForCompletion":0\.2/);
      assert.equal(await root.parseZipJson(await zip(files)), expected);
      assert.equal(await root.parseRemoteJson(storage), expected);
      files.set('lom.xml', lom('abc'));
      assert.equal(root.parsePackage(files).error, 'PARSE');
      assert.equal(JSON.parse(await root.parseZipJson(await zip(files))).error, 'PARSE');
      assert.equal(JSON.parse(await root.parseRemoteJson(storage)).error, 'PARSE');
    }
  }
});

test('unbound metadata cannot trigger a storage read or fail a valid course', async () => {
  const xml = manifest.replace('</resources>', '</resources>' +
    '<extension><file><Metadata LOCATION="ignored.xml"/></file></extension>' +
    '<extension><metadata><location>ignored.xml</location></metadata></extension>');
  const files = new Map(course).set('imsmanifest.xml', xml);
  const reads = [];
  const actual = await root.parseRemoteJson({
    list: () => [...files.keys(), 'ignored.xml'],
    read(path) {
      reads.push(path);
      if (path === 'ignored.xml') throw new Error('unexpected metadata read');
      return files.get(path);
    },
  });
  assert.deepEqual(reads.sort(), ['imsmanifest.xml', 'metadata/lesson.xml']);
  assert.equal(actual, root.parsePackageJson(files));
});

test('storage resolves dot segments while ZIP metadata keeps literal member names', async () => {
  for (const meta of ['<Metadata LOCATION="./lom.xml"/>',
    '<Metadata><Location>./lom.xml</Location></Metadata>']) {
    const xml = manifest.replace('<adlcp:location>metadata/lesson.xml</adlcp:location>', '')
      .replace('/>\n  </resources>', '><file href="birds.html">' + meta + '</file></resource></resources>');
    const files = new Map([['imsmanifest.xml', xml], ['lom.xml', course.get('metadata/lesson.xml')]]);
    const reads = [];
    const storage = { list: () => files.keys(), read(p) { reads.push(p); return files.get(p); } };
    const expected = root.parsePackageJson(new Map(files).set('./lom.xml', files.get('lom.xml')));
    assert.match(expected, /Identify a sparrow/);
    assert.equal(await root.parseRemoteJson(storage), expected);
    assert.deepEqual(reads, ['imsmanifest.xml', 'lom.xml']);
    const exact = root.parsePackageJson(new Map([['imsmanifest.xml', xml]]));
    assert.equal(await root.parseZipJson(await zip(files)), exact);
    files.set('lom.xml', '<lom><technical><ScormEnginePackageProperties>' +
      '<behavior thresholdScoreForCompletion="abc"/></ScormEnginePackageProperties></technical></lom>');
    assert.equal(JSON.parse(await root.parseRemoteJson(storage)).error, 'PARSE');
    assert.equal(await root.parseZipJson(await zip(files)), exact);
  }
});
