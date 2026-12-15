import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePackage, parsePackageJson } from '../dist/core.js';
import { parseZip } from '../dist/zip.js';
import { course, manifest, zip } from './package.mjs';

const modern = manifest.replace('1.2</schemaversion>', '2004 4th Edition</schemaversion>');
const parse = (text, file = 'imsmanifest.xml') => parsePackage(new Map([[file, text]]));
const cmi5 = '<courseStructure><course id="birds"><title><langstring>Birds</langstring></title>' +
  '</course><au id="one"><url>intro.html</url></au></courseStructure>';
const tinCan = '<tincan><activities><activity id="birds" type="lesson"><name>Birds</name>' +
  '<launch>intro.html</launch></activity></activities></tincan>';

test('required identifiers and activity type cannot be absent or blank in a successful result', () => {
  for (const [file, source] of [
    ['imsmanifest.xml', manifest.replace('identifier="birds"', '')],
    ['imsmanifest.xml', modern.replace('identifier="birds"', 'identifier="  "')],
    ['cmi5.xml', cmi5.replace('id="birds"', '')],
    ['cmi5.xml', cmi5.replace('</courseStructure>', '<au id=" "/></courseStructure>')],
    ['tincan.xml', tinCan.replace('type="lesson"', '')],
    ['tincan.xml', tinCan.replace('</activities>', '<activity/></activities>')],
  ]) {
    assert.deepEqual(parse(source, file), {
      error: 'PARSE', errors: [], warnings: [], diagnostics: [],
    }, file);
  }
});

test('SCORM 1.2 leaves unsupported scores, timeouts and unidentified item details out', () => {
  for (const score of ['-1', '101', '0x10', '1e999']) {
    const xml = manifest.replace('>75<', '>' + score + '<')
      .replace('</item>', '<adlcp:timelimitaction>end</adlcp:timelimitaction></item>')
      .replace('</organization>', '<item><adlcp:masteryscore>80</adlcp:masteryscore></item></organization>');
    assert.deepEqual(parse(xml).details, { masteryScores: {}, prerequisites: {} });
  }
  for (const score of ['0', '100']) {
    assert.deepEqual(parse(manifest.replace('>75<', '>' + score + '<')).details.masteryScores,
      { intro: Number(score) });
  }
});

test('SCORM 2004 rejects invalid completion measures and nonfinite weights', () => {
  for (const attr of ['minProgressMeasure="invalid"', 'progressWeight="Infinity"',
    'minProgressMeasure="invalid" progressWeight="Infinity"', 'progressWeight="2"']) {
    const result = parse(modern.replace('</item>', '<completionThreshold ' + attr + '/></item>'));
    assert.deepEqual(result, { error: 'PARSE', errors: [], warnings: [], diagnostics: [] });
  }
});

test('SCORM 2004 retains supported controls and completion defaults', () => {
  const result = parse(modern.replace('</item>', `
    <sequencing><rollupRules>
      <rollupRule><rollupAction action="end"/></rollupRule>
      <rollupRule><rollupAction action="completed"/></rollupRule>
    </rollupRules></sequencing>
    <presentation><navigationInterface>
      <hideLMSUI>start</hideLMSUI><hideLMSUI>exit</hideLMSUI>
    </navigationInterface></presentation>
    <completionThreshold/>
  </item>`));
  assert.deepEqual(result.details, {
    sequencingLevel: 'FULL',
    rollupActions: { intro: ['completed'] },
    hiddenNavigation: { intro: ['exit'] },
    completionThresholds: { intro: { completedByMeasure: false, minProgressMeasure: 1, progressWeight: 1 } },
  });
});

test('SCORM sequencing recognizes numeric and whitespace-padded XML booleans', () => {
  for (const control of [
    'controlMode choice="0"', 'controlMode useCurrentAttemptObjectiveInfo=" false "',
    'deliveryControls tracked=" 0 "', 'deliveryControls completionSetByContent="1"',
    'randomizationControls reorderChildren="1"',
  ]) {
    const xml = modern.replace('</item>', '<sequencing><' + control + '/></sequencing></item>');
    assert.equal(parse(xml).details.sequencingLevel, 'FULL', control);
  }
});

test('only a blank SCO href is reported when item IDs repeat', () => {
  const xml = manifest.replace('</organization>', '<item identifier=" intro " identifierref="empty"/></organization>')
    .replace('</resources>', '<resource identifier="empty" adlcp:scormtype="sco" href=" "/></resources>');
  const result = parse(xml);
  assert.equal(result.launchUrl, 'birds.html?x=1&y=2');
  assert.deepEqual(result.errors, ['SCORM12_MISSING_LAUNCH_URL']);
});

test('local LOM references resolve dot segments inside the course only', async () => {
  const files = new Map(course);
  files.set('imsmanifest.xml', manifest.replace('metadata/', './other/../metadata/'));
  assert.equal(parsePackage(files).description, 'Identify a sparrow');
  assert.equal((await parseZip(await zip(files))).description, 'Identify a sparrow');
  for (const path of ['../lesson.xml', '/lesson.xml', 'lesson.txt']) {
    files.set('imsmanifest.xml', manifest.replace('metadata/lesson.xml', path));
    files.set(path, files.get('metadata/lesson.xml'));
    assert.equal(parsePackage(files).description, null);
  }
});

test('foreign cmi5 names cannot replace course, activity, URL or attribute values', () => {
  const xml = `<courseStructure xmlns="urn:cmi5" xmlns:vendor="urn:vendor">
    <vendor:course/><course id="birds"><title><langstring>Birds</langstring></title>
      <vendor:au/><contextTemplate><au>example</au></contextTemplate></course>
    <au id="one" vendor:id="other" vendor:moveOn="Passed">
      <vendor:url>ignored</vendor:url><url>intro.html</url>
    </au>
  </courseStructure>`;
  const result = parse(xml, 'cmi5.xml');
  assert.equal(result.launchUrl, 'intro.html');
  assert.deepEqual(result.details.unitIds, ['one']);
  assert.deepEqual(result.details.courseContextTemplate, { au: 'example' });
  assert.deepEqual(result.details.moveOn, {});
});

test('cmi5 moveOn and mastery scores use the supported vocabulary and unit interval', () => {
  const xml = cmi5.replace('</courseStructure>', `
    <au id="two" moveOn="Later" masteryScore="1.1"/>
    <au id="three" moveOn="__proto__" masteryScore="-0.01"/>
    <au id="four" moveOn="NotApplicable" masteryScore="1"/>
  </courseStructure>`);
  const result = parse(xml, 'cmi5.xml');
  assert.deepEqual(result.details.moveOn, { four: 'NOT_APPLICABLE' });
  assert.deepEqual(result.details.masteryScores, { four: 1 });
});

test('validate every completion score and bind the last valid occurrence', () => {
  const score = value => `<thresholdScoreForCompletion>${value}</thresholdScoreForCompletion>`;
  for (const separator of ['', '</behavior><behavior>']) {
    for (const [first, last] of [['0.1', 'bad'], ['bad', '0.2'], ['0.1', '0.2'], ['0.1', '']]) {
      const xml = modern.replace('</metadata>', `<lom><technical><ScormEnginePackageProperties>
        <behavior>${score(first)}${separator}${score(last)}</behavior>
      </ScormEnginePackageProperties></technical></lom></metadata>`);
      const files = new Map([['imsmanifest.xml', xml]]);
      const full = JSON.parse(parsePackageJson(files));
      if (first === 'bad' || last === 'bad') {
        assert.equal(parsePackage(files).error, 'PARSE');
        assert.equal(full.error, 'PARSE');
      } else {
        const properties = full.metadata.manifest.metadata.lom.technical.packageProperties;
        assert.equal(properties.behavior.thresholdScoreForCompletion, last ? 0.2 : null);
      }
    }
  }
});

test('validate mixed-case completion scores in referenced resource metadata', () => {
  const xml = modern.replace('y=2"/>', 'y=2"><metadata><adlcp:location>unit.xml</adlcp:location></metadata></resource>');
  const files = new Map([['imsmanifest.xml', xml]]);
  for (const behavior of [
    '<BEHAVIOR><thresholdscoreforcompletion>NaN</thresholdscoreforcompletion></BEHAVIOR>',
    '<behavior thresholdScoreForCompletion="NaN"/>',
  ]) {
    files.set('unit.xml', `<lom><technical><scormenginepackageproperties>${behavior}</scormenginepackageproperties></technical></lom>`);
    assert.equal(parsePackage(files).error, 'PARSE');
    assert.equal(JSON.parse(parsePackageJson(files)).error, 'PARSE');
    files.delete('unit.xml');
    assert.equal(parsePackage(files).moduleType, 'SCORM_2004');
  }
});
