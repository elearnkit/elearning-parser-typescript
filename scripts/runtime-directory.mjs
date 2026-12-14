import { join, relative, sep } from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { readEntries } from '../dist/entries.js';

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

// Only decoded metadata and presence markers cross the runtime boundary.
export async function directoryFiles(root) {
  const entries = await readEntries(directoryEntries(root));
  if (!entries) throw new Error('Invalid package directory');
  return [...entries];
}
