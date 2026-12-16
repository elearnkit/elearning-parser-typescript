import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePackage, parsePackageJson } from '../dist/index.js';

const moduleFiles = (orgs, lom = '') => new Map([['imsmanifest.xml',
  '<Manifest identifier="m"><metadata><schemaversion>1.2</schemaversion>' + lom +
  '</metadata><Organizations default="main">' + orgs +
  '</Organizations><resources><Resource identifier="r" href="r.html" scormtype="sco"/>' +
  '</resources></Manifest>']]);

const org = (tag, id, label) => '<' + tag + ' identifier="' + id + '"><Title>' + label +
  '</Title><Item identifier="unit" identifierref="r"/></' + tag + '>';

test('summary and full metadata use the last organization spelling group', () => {
  const a = org('Organization', 'other', 'First');
  const b = org('organization', 'main', 'Second');
  for (const [xml, title] of [[a + b, 'Second'], [b + a, 'First'], [a, 'First']]) {
    const files = moduleFiles(xml);
    assert.equal(parsePackage(files).title, title);
    const { organizationList } = JSON.parse(parsePackageJson(files)).metadata.manifest.organizations;
    assert.deepEqual(organizationList.map(x => x.title), [title]);
  }
});

test('legacy IDs and LOM locations retain significant whitespace', () => {
  const files = moduleFiles(org('organization', 'a', 'First') + org('organization', ' main ', 'Second'),
    '<location> lom.xml </location>');
  files.set('lom.xml', '<lom><general><description><string>External</string></description></general></lom>');
  assert.equal(parsePackage(files).title, 'First');
  assert.equal(parsePackage(files).description, null);
  assert.equal(JSON.parse(parsePackageJson(files)).metadata.manifest.metadata.lom, null);
});

for (const value of ['-1:00', '-PT1H']) test('reject duration ' + value, () => {
  const files = moduleFiles(org('organization', 'main', 'Course'),
    '<lom><technical><duration><duration>' + value + '</duration></duration></technical></lom>');
  assert.equal(parsePackage(files).error, 'PARSE');
});

test('SCORM detection uses the exact schema tag before binding', () => {
  const files = moduleFiles(org('organization', 'main', 'Course'));
  files.set('imsmanifest.xml', files.get('imsmanifest.xml')
    .replace('<schemaversion>1.2</schemaversion>', '<SchemaVersion>2004 2nd Edition</SchemaVersion>'));
  assert.equal(parsePackage(files).moduleType, 'SCORM_12');
});

test('SCORM 2004 keeps the root identifier and external location verbatim', () => {
  const files = moduleFiles(org('organization', 'main', 'Course'), '<location> lom.xml </location>');
  files.set('imsmanifest.xml', files.get('imsmanifest.xml')
    .replace('1.2', '2004 2nd Edition').replace('"m"', '" main "'));
  files.set('lom.xml', '<lom><general><description><string>External</string></description></general></lom>');
  const summary = parsePackage(files);
  assert.equal(summary.moduleType, 'SCORM_2004');
  assert.equal(summary.description, null);
  assert.deepEqual(summary.errors, []);
  const full = JSON.parse(parsePackageJson(files));
  assert.equal(full.metadata.manifest.identifier, ' main ');
  assert.equal(full.metadata.manifest.metadata.lom, null);
  assert.deepEqual(full.validation.errors, []);
});
