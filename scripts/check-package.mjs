// Check the actual tarball outside the checkout to catch absent files or broken exports.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { manifests } from './release.mjs';
import { manifest } from '../test/package.mjs';

const cwd = mkdtempSync(join(tmpdir(), 'parser-consumer-'));
const run = (tool, ...args) => execFileSync(tool, args, { cwd, stdio: 'inherit' });
try {
  const { npm } = manifests();
  const file = npm.name.slice(1).replace('/', '-') + '-' + npm.version + '.tgz';
  execFileSync('npm', ['pack', '--pack-destination', cwd], { stdio: 'inherit' });
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}\n');
  run('npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', './' + file);
  copyFileSync('examples/inspect.ts', join(cwd, 'inspect.ts'));
  const imports = Object.keys(npm.exports).map(key =>
    'import ' + JSON.stringify(npm.name + key.slice(1)) + ';');
  writeFileSync(join(cwd, 'exports.ts'), imports.join('\n') + '\n');
  run(resolve('node_modules/.bin/tsc'), '--noEmit', '--strict', '--module', 'nodenext',
    '--target', 'es2022', '--typeRoots', resolve('node_modules/@types'), '--types', 'node',
    'inspect.ts', 'exports.ts');
  run(process.execPath, 'exports.ts');
  writeFileSync(join(cwd, 'imsmanifest.xml'), manifest);
  run(process.execPath, 'inspect.ts', cwd);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
