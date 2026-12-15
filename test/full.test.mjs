import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePackageJson, parseZipJson } from '../dist/index.js';
import { Decimal, encode } from '../dist/wire.js';
import { course, manifest, zip } from './package.mjs';

test('complete JSON includes organization metadata and dependency warnings in every form', async () => {
  const version =
    '<metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>';
  const xml = manifest
    .replace(/<metadata>[\s\S]*?<\/metadata>/, '')
    .replace('</organization>', version + '</organization>')
    .replace(
      '</resources>',
      '<resource identifier="library" adlcp:scormtype="asset"/></resources>',
    );
  const files = new Map([
    ['imsmanifest.xml', xml],
    ['xAPI.js', ''],
  ]);
  const raw = parsePackageJson(files);
  const { metadata, validation, valid } = JSON.parse(raw);
  assert.equal(metadata.manifest.organizations.organizationList[0].metadata.schemaVersion, '1.2');
  assert.equal(metadata.xapiEnabled, true);
  assert.equal(valid, true);
  assert.deepEqual(validation.warnings, validation.allIssues);
  assert.equal(validation.warnings[0].code, 'ORPHANED_RESOURCE');
  assert.equal(validation.warnings[0].location, "resources/resource[@identifier='library']");
  assert.equal(await parseZipJson(await zip(files)), raw);
  assert.equal(await parseZipJson(await zip([...files].map(([k, v]) => ['course/' + k, v]))), raw);
});

test('full output keeps external LOM and distinguishes failures', async () => {
  assert.match(parsePackageJson(course), /Identify a sparrow/);
  assert.equal(parsePackageJson(new Map()), '{"error":"DETECTION","validation":null}');
  assert.equal(await parseZipJson(new Uint8Array()), '{"error":"PARSE","validation":null}');
});

test('numeric keys, decimals, control escapes and literal backslashes retain their bytes', () => {
  assert.equal(
    encode({ 2: '\x1a', 10: new Decimal('0.6000'), text: '\\u001a🧭' }),
    '{"10":0.6000,"2":"\\u001A","text":"\\\\u001a🧭"}',
  );
});
