// The spec runner supplies paths. Only this test harness needs filesystem access.
// Pass the actual ZIP or the decoded fixture entries into the selected runtime.
import { createInterface } from 'node:readline';
import { isAbsolute } from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { directoryFiles } from './runtime-directory.mjs';
import { summaryJson } from './project.mjs';

async function start(target) {
  if (target === 'browser') {
    const { startBrowser } = await import('./runtime-browser.mjs');
    return startBrowser();
  }
  if (target === 'workerd') {
    const { localWorker } = await import('../test/runtimes/local-worker.mjs');
    const worker = await localWorker('scripts/runtime-worker.mjs');
    return {
      async parse(path, entries, full) {
        const response = await worker.dispatchFetch('http://parser.local/' + (entries ? 'files' : 'zip'), {
          method: 'POST', headers: { 'X-Full': String(full) },
          body: entries ? JSON.stringify({entries, path}) : await readFile(path),
        });
        if (!response.ok) throw new Error(await response.text());
        return full ? response.text() : response.json();
      },
      close: () => worker.dispose(),
    };
  }
  if (target !== 'deno' && target !== 'bun') throw new Error('Unknown runtime: ' + target);
  const { parsePackage, parseZip, parsePackageJson, parseZipJson } = await import('@elearnkit/elearning-parser');
  return {
    async parse(path, entries, full) {
      if (full) return entries ? parsePackageJson(new Map(entries), path) : parseZipJson(await readFile(path));
      return entries ? parsePackage(new Map(entries)) : parseZip(await readFile(path));
    },
  };
}

const adapter = await start(process.argv[2]);
try {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const { path, protocol } = JSON.parse(line);
    if (![2, 3, 4].includes(protocol) || !isAbsolute(path)) throw new Error('Invalid spec request');
    const entries = (await stat(path)).isDirectory() ? await directoryFiles(path) : null;
    const full = protocol === 4;
    const result = await adapter.parse(path, entries, full);
    console.log(full ? result : await summaryJson(result, protocol, () => adapter.parse(path, entries, true)));
  }
} finally {
  await adapter.close?.();
}
