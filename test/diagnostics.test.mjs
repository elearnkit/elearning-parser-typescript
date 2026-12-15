import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePackage } from '../dist/core.js';
import { project } from '../scripts/project.mjs';
import { manifest } from './package.mjs';

test('protocol 3 preserves repeated issues, severity and relative source names', () => {
  const xml = manifest.replace('</organization>', `
    <item identifier="b" identifierref="missing"/>
    <item identifier="c" identifierref="missing"/>
  </organization>`).replace('</resources>', '<resource identifier="unused"/></resources>');
  const location = 'imsmanifest.xml';
  const result = parsePackage(new Map([[location, xml]]));
  const error = { code: 'SCORM12_MISSING_RESOURCE_REF', severity: 'ERROR', location };
  assert.deepEqual(project(result, 3).diagnostics, [
    error, error, { code: 'ORPHANED_RESOURCE', severity: 'WARNING', location },
  ]);
  assert.equal('diagnostics' in project(result, 2), false);
  assert.throws(() => project(result, 4));
  assert.deepEqual(parsePackage(new Map()).diagnostics, []);
});

test('protocol 2 projection preserves the original result and omits new detail fields', () => {
  const source = manifest.replace('</item>', '<adlcp:timelimitaction>exit,message</adlcp:timelimitaction></item>');
  const parsed = parsePackage(new Map([['imsmanifest.xml', source]]));
  assert.equal('timeLimitActions' in project(parsed, 2).details, false);
  assert.deepEqual(parsed.details.timeLimitActions, { intro: 'exit,message' });
});

test('Tin Can launch alternatives and namespaced text extensions stay on the first activity', () => {
  const result = parsePackage(new Map([['tincan.xml', `
    <tincan xmlns:e="https://elearnkit.dev/ns/tincan"><activities>
      <activity id="a" type="lesson"><name>Maps</name><launch>a.html</launch><launch lang="fr">fr.html</launch>
        <e:extensions>
          <extension key="other">ignore</extension>
          <e:extension key="https://example.org/topic"> Maps &amp; routes </e:extension>
        </e:extensions>
      </activity>
      <activity id="b"><launch>b.html</launch></activity>
    </activities></tincan>`]]));
  assert.equal(result.launchUrl, 'a.html');
  assert.deepEqual(result.details.localizedLaunches, { und: 'a.html', fr: 'fr.html' });
  assert.deepEqual(result.details.extensions, { 'https://example.org/topic': 'Maps & routes' });
});
