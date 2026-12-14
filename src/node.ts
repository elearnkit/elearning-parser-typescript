import { openAsBlob } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parsePackage } from './core.ts';
import { readEntries, type PackageEntry } from './entries.ts';
import { failure, type ParseResult } from './types.ts';
import { parseZip } from './zip.ts';

async function* entries(root: string, prefix = ''): AsyncGenerator<PackageEntry> {
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) yield* entries(root, name + '/');
    if (entry.isFile()) yield { name, read: () => readFile(join(root, name), 'utf8') };
  }
}

/** Parse a local ZIP or directory. Filesystem errors reject the promise. */
export async function parsePath(path: string): Promise<ParseResult> {
  if (!(await stat(path)).isDirectory()) return parseZip(await openAsBlob(path));
  const files = await readEntries(entries(path));
  return files ? parsePackage(files) : failure('PARSE');
}
