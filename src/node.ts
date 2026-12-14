import { openAsBlob } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parsePackage, parseZip, type ParseResult } from './index.js';

/** Parse a local ZIP or directory. Filesystem errors reject the promise. */
export async function parsePath(path: string): Promise<ParseResult> {
  if (!(await stat(path)).isDirectory()) return parseZip(await openAsBlob(path));
  const files = new Map<string, string>();
  async function visit(prefix: string) {
    for (const entry of await readdir(join(path, prefix), { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) await visit(name + '/');
      if (!entry.isFile()) continue;
      if (name === 'xAPI.js' || name === 'sendStatement.js') files.set(name, '');
      else if (/\.(xml|crs|au|des|cst)$/i.test(name)) {
        files.set(name, await readFile(join(path, name), 'utf8'));
      }
    }
  }
  await visit('');
  return parsePackage(files);
}
