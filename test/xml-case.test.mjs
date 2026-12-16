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

test('negative duration is a parse failure', () => {
  const files = moduleFiles(org('organization', 'main', 'Course'),
    '<lom><technical><duration><duration>-1:00</duration></duration></technical></lom>');
  assert.equal(parsePackage(files).error, 'PARSE');
});
