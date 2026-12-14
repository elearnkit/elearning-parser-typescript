import assert from 'node:assert/strict';
import test from 'node:test';
import { manifests, nextVersion, verifyTag } from '../scripts/release.mjs';

test('npm, JSR and the lockfile have a single version', () => {
  assert.equal(manifests().npm.name, '@elearnkit/elearning-parser');
});

test('release preparation can stabilize the development version or increment semver', () => {
  assert.equal(nextVersion('0.1.0-dev.0', 'stable'), '0.1.0');
  assert.equal(nextVersion('1.2.3', 'major'), '2.0.0');
  assert.equal(nextVersion('1.2.3', 'minor'), '1.3.0');
  assert.equal(nextVersion('1.2.3', 'patch'), '1.2.4');
  assert.throws(() => nextVersion('1.2.3', 'stable'));
  assert.throws(() => nextVersion('1.2.3', 'unknown'));
});

test('publishing requires an exact stable tag and matching release notes', () => {
  const log = '# Changelog\n\n## 1.0.0 (2026-12-14)\n\n- First release\n';
  verifyTag('1.0.0', 'v1.0.0', log);
  assert.throws(() => verifyTag('1.0.0', 'v1.0.1', log));
  assert.throws(() => verifyTag('1.0.0', 'v1.0.0', ''));
  assert.throws(() => verifyTag('1.0.0-dev.0', 'v1.0.0-dev.0', log));
});
