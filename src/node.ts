/**
 * Read ZIP files and unpacked directories from the Node.js filesystem.
 * Use parsePath for a summary or parsePathJson for full JSON.
 *
 * @module
 */

import { readArchive } from './archive.ts';
import { FileReader } from './file-reader.ts';
import { openAsBlob } from 'node:fs';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parsePackage, parsePackageJson } from './core.ts';
import { readEntries, type PackageEntry } from './entries.ts';
import { failure, type ParseResult } from './types.ts';
import { parseZip, parseZipJson } from './zip.ts';

async function* entries(root: string, directories: Set<string>, prefix = ''): AsyncGenerator<PackageEntry> {
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) {
      directories.add(name);
      yield* entries(root, directories, name + '/');
    }
    if (entry.isFile()) yield { name, read: () => readFile(join(root, name), 'utf8') };
  }
}

function readDirectory(path: string) {
  // A path such as sub/../lom.xml requires sub to exist, even when empty.
  const directories = new Set<string>();
  return readEntries(entries(path, directories), undefined, { directories });
}

// Deno's openAsBlob reads the entire file even for a small slice.
async function readFileArchive(path: string) {
  const file = await open(path, 'r');
  try {
    return await readArchive(new FileReader(file, (await file.stat()).size));
  } finally {
    await file.close();
  }
}

/** Parse a local ZIP or directory. Filesystem errors reject the promise. */
export async function parsePath(path: string): Promise<ParseResult> {
  if (!(await stat(path)).isDirectory()) {
    if (!('Deno' in globalThis)) return parseZip(await openAsBlob(path));
    const data = await readFileArchive(path);
    return data ? parsePackage(data.files) : failure('PARSE');
  }
  const files = await readDirectory(path);
  return files ? parsePackage(files) : failure('PARSE');
}

/** Parse a local ZIP or directory. Filesystem errors reject the promise. */
export async function parsePathJson(path: string): Promise<string> {
  if (!(await stat(path)).isDirectory()) {
    if (!('Deno' in globalThis)) return parseZipJson(await openAsBlob(path));
    const data = await readFileArchive(path);
    return data ? parsePackageJson(data.files, data.base) : '{"error":"PARSE","validation":null}';
  }
  const files = await readDirectory(path);
  return files ? parsePackageJson(files, resolve(path)) : '{"error":"PARSE","validation":null}';
}
