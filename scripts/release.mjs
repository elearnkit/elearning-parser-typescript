import { readFileSync } from 'node:fs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));

export function manifests() {
  const npm = read('package.json');
  const jsr = read('deno.json');
  const lock = read('package-lock.json');
  for (const entry of [jsr, lock, lock.packages['']]) {
    if (entry.version !== npm.version || entry.name !== npm.name) {
      throw new Error('Inconsistent name or version across npm, JSR and the lockfile');
    }
  }
  return { npm, jsr, lock };
}

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function nextVersion(version, bump) {
  const base = version.split('-')[0];
  if (!stable.test(base)) throw new Error('Invalid version');
  if (bump === 'stable' && version.includes('-')) return base;
  const index = ['major', 'minor', 'patch'].indexOf(bump);
  if (index === -1) throw new Error('Choose major, minor, patch or stable (for a prerelease)');
  return base.split('.').map((part, i) => {
    if (i < index) return part;
    return i === index ? Number(part) + 1 : 0;
  }).join('.');
}

export function verifyTag(version, tag, changelog) {
  if (!stable.test(version) || tag !== 'v' + version) throw new Error('Expected matching stable vX.Y.Z tag');
  if (!changelog.split('\n').some(line => line.startsWith('## ' + version + ' ('))) {
    throw new Error('Missing changelog entry for ' + version);
  }
}
