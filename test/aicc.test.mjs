import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePackage } from '../dist/index.js';

function course(expression = '') {
  return new Map([
    ['Demo.CRS', '\uFEFF[COURSE]\r\nCourse_ID=abc\r\nCourse_Title=2 + 2 = 4\r\nVersion=1.0\r\n[Other]\r\nCourse_Title=Unused'],
    ['demo.AU', 'system_id,file_name\nONE,"one.html?x=1,2"\nTWO,two.html\nTHREE,three.html'],
    ['demo.des', 'system_id,description\nTWO,Second\nONE,"First, ""start""\r\nhere"'],
    ['DEMO.cst', 'block,member,prerequisites\nroot,ONE,\nroot,THREE,' + expression],
  ]);
}

test('AICC preserves case, joins descriptors by ID and reads multiline CSV', () => {
  const result = parsePackage(course());
  assert.equal(result.moduleType, 'AICC');
  assert.equal(result.manifestFile, 'Demo.CRS');
  assert.equal(result.version, '1.0');
  assert.equal(result.title, '2 + 2 = 4');
  assert.equal(result.description, 'First, "start"\nhere');
  assert.equal(result.launchUrl, 'one.html?x=1,2');
  assert.deepEqual(result.details.unitIds, ['ONE', 'TWO', 'THREE']);
  assert.deepEqual(result.details.prerequisites, []);
});

test('AICC prerequisites preserve precedence, grouping and optional references', () => {
  const cases = [
    ['ONE | TWO & !*ONE', ['ONE', 'TWO', 'ONE', 'NOT', 'AND', 'OR']],
    ['(ONE or TWO) and not *ONE', ['ONE', 'TWO', 'OR', 'ONE', 'NOT', 'AND']],
    ['!!*ONE', ['ONE', 'NOT', 'NOT']],
  ];
  for (const [expression, postfix] of cases) {
    assert.deepEqual(parsePackage(course(expression)).details.prerequisites, [
      { unitId: 'THREE', postfix, optional: ['ONE'] },
    ]);
  }
});

test('AICC rejects incomplete operators and mismatched parentheses', () => {
  for (const expression of ['ONE AND', '(ONE', 'ONE)', 'ONE TWO', 'ONE OR *']) {
    assert.equal(parsePackage(course(expression)).error, 'PARSE', expression);
  }
});

test('AICC distinguishes incomplete file sets from recognized but invalid courses', () => {
  const files = course();
  files.set('Demo.CRS', '[Course]\nCourse_ID=abc');
  assert.deepEqual(parsePackage(files).errors, ['AICC_MISSING_TITLE']);
  files.delete('DEMO.cst');
  assert.equal(parsePackage(files).error, 'DETECTION');
});

test('the first ROOT member selects the launch and descriptor independently of AU order', () => {
  const files = course();
  files.set('DEMO.cst', 'block,member,prerequisites\nblock,ONE,\nRoOt,TWO,\nROOT,THREE,TWO');
  const result = parsePackage(files);
  assert.equal(result.launchUrl, 'two.html');
  assert.equal(result.description, 'Second');
  assert.deepEqual(result.details.unitIds, ['ONE', 'TWO', 'THREE']);
  files.set('DEMO.cst', 'block,member,prerequisites\nblock,TWO,');
  assert.equal(parsePackage(files).launchUrl, 'two.html');
});

test('multiline course description fills a missing launch descriptor and ends at the next section', () => {
  const files = course();
  files.set('Demo.CRS', files.get('Demo.CRS') +
    '\r\n[Course_Description]\r\nFirst.\r\n\r\nA=B.\r\n[Other]\r\nIgnored');
  assert.equal(parsePackage(files).description, 'First, "start"\nhere');
  files.set('demo.des', 'system_id,description\nTWO,Second');
  assert.equal(parsePackage(files).description, 'First.\n\nA=B.');
});

test('prerequisite owners must reference an existing AICC unit', () => {
  const files = course();
  files.set('DEMO.cst', files.get('DEMO.cst') + '\nsection,MISSING,ONE');
  assert.equal(parsePackage(files).error, 'PARSE');
});

test('reject trailing text after a closing CSV quote in optional tables', () => {
  const files = course();
  files.set('demo.pre', 'source,target\nONE,"TWO"x\n');
  assert.equal(parsePackage(files).error, 'PARSE');
});
