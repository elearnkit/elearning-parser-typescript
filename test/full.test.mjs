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

test('the complete model preserves Java collection order and groups repeated local names', () => {
  const source = `<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
    <course id="course"><title><langstring>Course</langstring></title></course>
    <block id="block"><au id="nested"><url>nested.html</url></au></block>
    <au id="direct"><url>direct.html</url><contextTemplate>
      <a:mode xmlns:a="urn:first">one</a:mode><b:mode xmlns:b="urn:second">two</b:mode>
    </contextTemplate></au>
  </courseStructure>`;
  const { metadata } = JSON.parse(parsePackageJson(new Map([['cmi5.xml', source]])));
  assert.deepEqual(metadata.assignableUnitIds, ['direct', 'nested']);
  assert.deepEqual(metadata.assignableUnitContextTemplates.direct.mode, ['one', 'two']);
});

test('full SCORM 1.2 uses literal legacy IDs, metadata locations and manifest-level validation', () => {
  const xml = manifest
    .replace('default="birdwatching"', 'default=" birdwatching "')
    .replace('metadata/lesson.xml', './other/../metadata/lesson.xml')
    .replace('</organization>', '<item identifier="intro" identifierref="start"/></organization>');
  const { metadata, validation } = JSON.parse(
    parsePackageJson(new Map(course).set('imsmanifest.xml', xml)),
  );
  assert.equal(metadata.manifest.metadata.lom, null);
  assert.deepEqual(
    validation.errors.map((e) => e.code),
    ['SCORM12_INVALID_DEFAULT_ORG'],
  );
});

test('full AICC takes launch parameters from the selected ROOT member', () => {
  const files = new Map([
    ['map.crs', '[Course]\nCourse_ID=map\nCourse_Title=Map'],
    ['map.cst', 'block,member\nROOT,TWO\nROOT,ONE'],
    ['map.des', 'system_id,title\nONE,North\nTWO,East'],
    [
      'map.au',
      'system_id,file_name,web_launch,mastery_score,max_score\nONE,a.html,a=1,1,1e-309\nTWO,b.html,b=2,0.5%,100',
    ],
  ]);
  const { metadata } = JSON.parse(parsePackageJson(files));
  assert.equal(metadata.manifest.launchUrl, 'b.html?b=2');
  assert.deepEqual(
    metadata.manifest.assignableUnits.map((u) => u.masteryScoreNormalized),
    [1, 0.5],
  );
});
