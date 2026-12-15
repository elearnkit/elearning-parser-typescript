import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePackage, parseZip } from '../dist/index.js';
import { manifest, zip } from './package.mjs';

const files = xml => new Map([['imsmanifest.xml', xml]]);
const parse = xml => parsePackage(files(xml));
const modern = manifest.replace('1.2</schemaversion>', '2004 4th Edition</schemaversion>');

test('a referenced asset before a SCO launches first without inflating SCO counts', async () => {
  const xml = manifest.replace('scormtype="sco"', 'scormtype="asset"')
    .replace('</organization>', '<item identifier="next" identifierref="sco"/></organization>')
    .replace('</resources>', '<resource identifier="sco" adlcp:scormtype="sco" href="next.html"/></resources>');
  for (const result of [parse(xml), await parseZip(await zip(files(xml)))]) {
    assert.equal(result.launchUrl, 'birds.html?x=1&y=2');
    assert.equal(result.multipleLaunchableUnits, false);
    assert.deepEqual(result.diagnostics, []);
  }
});

test('an item may launch an untyped SCORM 2004 resource but still needs an href', () => {
  const xml = modern.replace('adlcp:scormtype="sco"', '');
  assert.equal(parse(xml).launchUrl, 'birds.html?x=1&y=2');
  assert.deepEqual(parse(xml.replace(/href="[^"]*"/, 'href=""')).errors,
    ['SCORM2004_MISSING_LAUNCH_URL']);
});

test('ID lookup trims organization and resource references for launch, counts and diagnostics', () => {
  const xml = modern.replace('default="birdwatching"', 'default=" birdwatching "')
    .replace('identifier="start"', 'identifier=" start  "')
    .replace('identifierref="start"', 'identifierref="  start"')
    .replace('</organization>', '<item identifier="other" identifierref="start "/></organization>');
  const result = parse(xml);
  assert.equal(result.launchUrl, 'birds.html?x=1&y=2');
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.multipleLaunchableUnits, true);
});

test('CAM 1.3 and an explicit v1p2 namespace identify SCORM 2004 second edition', () => {
  const cam = manifest.replace('1.2</schemaversion>', 'CAM 1.3</schemaversion>');
  const noVersion = manifest.replace(/<schemaversion>.*?<\/schemaversion>/, '')
    .replace('adlcp_rootv1p2', 'adlcp_v1p2').replaceAll('adlcp:', 'cp:').replace('xmlns:adlcp=', 'xmlns:cp=');
  assert.equal(parse(cam).edition, 'SCORM_2004_2ND_EDITION');
  assert.equal(parse(noVersion).edition, 'SCORM_2004_2ND_EDITION');
  assert.equal(parse(noVersion.replace('adlcp_v1p2', 'adlcp_v1p3')).error, 'DETECTION');
  assert.equal(parse(noVersion.replace('adlcp_v1p2', 'adlcp_v1p2-other')).error, 'DETECTION');
  assert.equal(parse(noVersion.replace('adlcp_v1p2', 'adlcp_rootv1p2')).error, 'DETECTION');
  assert.equal(parse(noVersion.replace('adlcp_v1p2', 'other') +
    '<!-- http://www.adlnet.org/xsd/adlcp_v1p2 -->').error, 'DETECTION');
});

test('empty and attribute thresholds default to one, text keeps an explicit zero', () => {
  const threshold = value => parse(modern.replace('</item>', value + '</item>'))
    .details.completionThresholds.intro;
  assert.deepEqual(threshold('<adlcp:completionThreshold/>'),
    { completedByMeasure: false, minProgressMeasure: 1, progressWeight: 1 });
  assert.deepEqual(threshold('<adlcp:completionThreshold progressWeight="0.25"/>'),
    { completedByMeasure: false, minProgressMeasure: 1, progressWeight: 0.25 });
  assert.deepEqual(threshold('<adlcp:completionThreshold minProgressMeasure="0"/>'),
    { completedByMeasure: false, minProgressMeasure: 0, progressWeight: 1 });
  assert.deepEqual(threshold('<adlcp:completionThreshold>0</adlcp:completionThreshold>'),
    { completedByMeasure: true, minProgressMeasure: 0, progressWeight: 1 });
});

test('third-edition text thresholds keep their meaning with schema hints in a ZIP', async () => {
  const threshold = '<adlcp:completionThreshold xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:xs="http://www.w3.org/2001/XMLSchema" xsi:type="xs:decimal">0.7</adlcp:completionThreshold>';
  const xml = modern.replace('4th Edition', '3rd Edition').replace('</item>', threshold + '</item>');
  for (const result of [parse(xml), await parseZip(await zip(files(xml)))]) {
    assert.deepEqual(result.details.completionThresholds.intro,
      { completedByMeasure: true, minProgressMeasure: 0.7, progressWeight: 1 });
  }
});

test('completedByMeasure accepts XML boolean spellings and surrounding whitespace', () => {
  for (const [value, expected] of [['1', true], [' true ', true], ['0', false], [' false ', false]]) {
    const threshold = '<adlcp:completionThreshold completedByMeasure="' + value + '"/>';
    const result = parse(modern.replace('</item>', threshold + '</item>'));
    assert.equal(result.details.completionThresholds.intro.completedByMeasure, expected, value);
  }
});

test('SCORM 2004 fallback requires an identified organization when a default was specified', () => {
  const xml = modern.replace('adlcp:scormtype="sco"', '').replace('default="birdwatching"', 'default="missing"');
  const validFallback = parse(xml);
  assert.equal(validFallback.launchUrl, 'birds.html?x=1&y=2');
  assert.deepEqual(validFallback.errors, ['SCORM2004_INVALID_DEFAULT_ORG']);
  assert.deepEqual(parse(xml.replace('identifier="birdwatching"', '')), {
    error: 'PARSE', errors: [], warnings: [], diagnostics: [],
  });
});
