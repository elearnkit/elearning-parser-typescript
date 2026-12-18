import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readEntries, type PackageEntry } from './entries.ts';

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

/** Read directory metadata for the Node adapter and portable fixture runner. */
export function readDirectory(path: string): Promise<Map<string, string> | undefined> {
  // A path such as sub/../lom.xml requires sub to exist, even when empty.
  const directories = new Set<string>();
  return readEntries(entries(path, directories), undefined, { directories });
}
