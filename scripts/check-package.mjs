// Keep both consumers outside the checkout so missing exports cannot resolve to local files.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { manifests } from './release.mjs';
import { course, zip } from '../test/package.mjs';

const root = mkdtempSync(join(tmpdir(), 'parser-consumers-'));
const { npm, jsr, lock } = manifests();
const run = (cwd, tool, ...args) => execFileSync(tool, args, { cwd, stdio: 'inherit' });
const install = (cwd, ...args) => run(cwd, 'npm', 'install',
  '--ignore-scripts', '--no-audit', '--no-fund', '--no-save', ...args);

function checkNpm(cwd, bytes) {
  const file = npm.name.slice(1).replace('/', '-') + '-' + npm.version + '.tgz';
  execFileSync('npm', ['pack', '--pack-destination', cwd], { stdio: 'inherit' });
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}\n');
  install(cwd, './' + file);
  copyFileSync('examples/inspect.ts', join(cwd, 'inspect.ts'));
  run(cwd, resolve('node_modules/.bin/tsc'), '--outDir', 'build', '--strict', '--module', 'nodenext',
    '--target', 'es2022', '--typeRoots', resolve('node_modules/@types'), '--types', 'node',
    'inspect.ts', 'consumer.ts');
  run(cwd, process.execPath, 'build/consumer.js');
  writeFileSync(join(cwd, 'course.zip'), bytes);
  run(cwd, process.execPath, 'build/inspect.js', 'course.zip');
}

function checkJsr(cwd) {
  // Deno links resolve a jsr: import without requiring a published version. Stage only
  // the declared source payload, without the checkout's package.json or node_modules.
  const staged = join(root, 'jsr');
  mkdirSync(staged);
  for (const path of ['deno.json', ...jsr.publish.include]) {
    cpSync(path, join(staged, path), { recursive: true });
  }
  writeFileSync(join(cwd, 'deno.json'), JSON.stringify({
    imports: { [jsr.name]: 'jsr:' + jsr.name + '@' + jsr.version },
    links: ['../jsr'],
    nodeModulesDir: 'manual',
  }));
  const deps = Object.keys(jsr.imports).map(name => name + '@' + lock.packages['node_modules/' + name].version);
  install(cwd, ...deps);
  run(cwd, 'deno', 'check', '--no-lock', 'consumer.ts');
  run(cwd, 'deno', 'run', '--no-lock', 'consumer.ts');
}

try {
  const bytes = await zip(course);
  const source = readFileSync('test/package-consumer.ts', 'utf8') +
    '\nawait check(new Map<string, string>(' + JSON.stringify([...course]) +
    '), new Uint8Array(' + JSON.stringify([...bytes]) + '));\n';
  for (const check of [checkNpm, checkJsr]) {
    const cwd = join(root, check.name);
    mkdirSync(cwd);
    writeFileSync(join(cwd, 'consumer.ts'), source);
    check(cwd, bytes);
    console.log(check.name + ' passed');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
