import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { manifests, nextVersion, verifyTag } from './release.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const { npm, jsr, lock } = manifests();
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const [command, tag] = process.argv.slice(2);
if (command === '--verify') {
  verifyTag(npm.version, tag, changelog);
} else {
  const version = nextVersion(npm.version, command);
  if (git('status', '--porcelain')) throw new Error('Start with a clean working tree');
  if (git('rev-parse', '--is-shallow-repository') !== 'false') throw new Error('Fetch full history first');
  const range = npm.version.includes('-') ? 'HEAD' : 'refs/tags/v' + npm.version + '..HEAD';
  const changes = git('log', '--no-merges', '--format=%s', range);
  if (!changes) throw new Error('No commits to include');
  const heading = '# Changelog\n';
  if (!changelog.startsWith(heading)) throw new Error('Expected a changelog heading');
  const date = new Date().toISOString().slice(0, 10);
  const section = '## ' + version + ' (' + date + ')\n\n' +
    changes.split('\n').map(title => '- ' + title).join('\n') + '\n';
  for (const entry of [npm, jsr, lock, lock.packages['']]) entry.version = version;
  for (const [file, data] of Object.entries({
    'package.json': npm, 'deno.json': jsr, 'package-lock.json': lock,
  })) writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  writeFileSync('CHANGELOG.md', heading + '\n' + section + changelog.slice(heading.length));
  console.log('Review the generated notes and version changes for ' + version + ' before committing.');
}
