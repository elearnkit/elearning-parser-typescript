import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePackage, parsePackageJson, parseZipJson } from '../dist/index.js';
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
      'system_id,file_name,web_launch,mastery_score,max_score\nONE,a.html,a=1,1,1e-309\nTWO,b.html#section,b=2,0.5%,100',
    ],
  ]);
  const { metadata } = JSON.parse(parsePackageJson(files));
  assert.equal(metadata.manifest.launchUrl, 'b.html#section?b=2');
  assert.deepEqual(
    metadata.manifest.assignableUnits.map((u) => u.masteryScoreNormalized),
    [1, 0.5],
  );
});

test('summary and complete response use the last repeated completion threshold', () => {
  const xml = manifest.replace('1.2</schemaversion>', '2004 4th Edition</schemaversion>')
    .replace('</item>', '<completionThreshold progressWeight="0.2" minProgressMeasure="0.1"/>' +
      '<completionThreshold progressWeight="0.7" minProgressMeasure="0.9"/></item>');
  const files = new Map(course).set('imsmanifest.xml', xml);
  const thresholds = parsePackage(files).details.completionThresholds;
  assert.equal(thresholds.intro.progressWeight, 0.7);
  assert.equal(thresholds.intro.minProgressMeasure, 0.9);
  assert.deepEqual(JSON.parse(parsePackageJson(files)).metadata.completionThresholds, thresholds);
});

test('unclosed CDATA cannot be repaired', () => {
  const files = new Map(course).set('metadata/lesson.xml', '<lom>one & two' + '<![CDATA['.repeat(10000));
  assert.equal(parsePackageJson(files), '{"error":"PARSE","validation":null}');
});

test('deep AICC prerequisites serialize without recursive stack growth', () => {
  const files = new Map([
    ['course.crs', '[Course]\nCourse_ID=map\nCourse_Title=Map'],
    ['course.cst', 'block,member,prerequisites\nROOT,A,\nROOT,B,' + '!'.repeat(10000) + 'A'],
    ['course.des', 'system_id,title\nA,North\nB,East'],
    ['course.au', 'system_id,file_name\nA,a.html\nB,b.html'],
  ]);
  const raw = parsePackageJson(files);
  assert.ok(raw.includes('"ast":{"children":[{"children":['));
  assert.ok(raw.endsWith('"warnings":[]}}'));
});

test('weights are checked before rounding and missing IDs never alias the string null', async () => {
  const { summaryJson } = await import('../scripts/project.mjs');
  const xml = manifest.replace('1.2</schemaversion>', '2004 4th Edition</schemaversion>')
    .replace('identifier="intro"', 'identifier="null"')
    .replace('</item>', '<completionThreshold progressWeight="0.2"/></item>' +
      '<item identifierref="start"><completionThreshold progressWeight="0.8"/></item>');
  const files = new Map(course).set('imsmanifest.xml', xml);
  const summary = await summaryJson(parsePackage(files), 3, () => parsePackageJson(files));
  assert.equal(JSON.parse(summary).details.completionThresholds.null.progressWeight, 0.2);
  files.set('imsmanifest.xml', xml.replace('0.2', '1.0000000000000001'));
  assert.equal(parsePackageJson(files), '{"error":"PARSE","validation":null}');
});

test('LOM repair respects literal spans even when they contain other delimiters', () => {
  const lom = '<lom><!-- <![CDATA[ --><?legacy <![CDATA[ ?><general><description>' +
    '<string>A & B <![CDATA[<!-- & <?]]></string></description></general></lom>';
  const files = new Map(course).set('metadata/lesson.xml', lom);
  const { metadata } = JSON.parse(parsePackageJson(files));
  const description = metadata.manifest.metadata.lom.general.description;
  assert.equal(description.langStrings[0].value, 'A & B <!-- & <?');
});

test('ZIP metadata keeps exact dot segments distinct from normalized paths', async () => {
  for (const location of ['./lom.xml', 'metadata/./lesson.xml']) {
    const files = new Map([
      ['imsmanifest.xml', manifest.replace('metadata/lesson.xml', location)],
      [location, course.get('metadata/lesson.xml')],
    ]);
    assert.equal(await parseZipJson(await zip(files)), parsePackageJson(files));
    files.set(location.replace('./', ''), '<lom><general/></lom>');
    const raw = parsePackageJson(files);
    assert.match(raw, /Identify a sparrow/);
    for (const root of ['', 'course/']) {
      assert.equal(await parseZipJson(await zip([...files].map(([k, v]) => [root + k, v]))), raw);
    }
  }
});
