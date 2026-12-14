// The spec runner supplies paths. Only this test harness needs filesystem access.
// Pass the actual ZIP or the decoded fixture entries into the selected runtime.
import { createInterface } from 'node:readline';
import { isAbsolute, join, relative, sep } from 'node:path';
import { readdir, readFile, stat } from 'node:fs/promises';
import { readEntries } from '../dist/entries.js';
import { project } from './project.mjs';

async function* directoryEntries(root) {
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    yield {
      name: relative(root, path).split(sep).join('/'),
      read: () => readFile(path, 'utf8'),
    };
  }
}

async function start(target) {
  if (target === 'browser') {
    const { startBrowser } = await import('./runtime-browser.mjs');
    return startBrowser();
  }
  if (target === 'workerd') {
    const { localWorker } = await import('../test/runtimes/local-worker.mjs');
    const worker = await localWorker('scripts/runtime-worker.mjs');
    return {
      async parse(path, entries) {
        const response = await worker.dispatchFetch('http://parser.local/' + (entries ? 'files' : 'zip'), {
          method: 'POST', body: entries ? JSON.stringify(entries) : await readFile(path),
        });
        if (!response.ok) throw new Error(await response.text());
        return response.json();
      },
      close: () => worker.dispose(),
    };
  }
  if (target !== 'deno' && target !== 'bun') throw new Error('Unknown runtime: ' + target);
  const { parsePackage, parseZip } = await import('@elearnkit/elearning-parser');
  return {
    async parse(path, entries) {
      return entries ? parsePackage(new Map(entries)) : parseZip(await readFile(path));
    },
  };
}

const adapter = await start(process.argv[2]);
try {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const { path, protocol } = JSON.parse(line);
    if (![2, 3].includes(protocol) || !isAbsolute(path)) throw new Error('Invalid spec request');
    const entries = (await stat(path)).isDirectory() ? [...await readEntries(directoryEntries(path))] : null;
    const result = await adapter.parse(path, entries);
    console.log(JSON.stringify(project(result, protocol)));
  }
} finally {
  await adapter.close?.();
}
