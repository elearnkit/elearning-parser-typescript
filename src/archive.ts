import { type Reader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { readEntries, type PackageEntry } from './entries.ts';

const MAX_METADATA_BYTES = 16 * 1024 * 1024;

export async function readArchive(source: Reader<unknown>): Promise<{
  files: Map<string, string>;
  base: string;
} | undefined> {
  const reader = new ZipReader(source, { useWebWorkers: false, checkSignature: true });
  let folder: string | undefined;
  async function* entries(): AsyncGenerator<PackageEntry> {
    const decoder = new TextDecoder();
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
      const part = entry.filename.split('/')[0];
      if (folder === undefined) folder = part === '.' || part === '..' ? '' : part;
      if (!entry.filename.startsWith(folder + '/')) folder = '';
      yield {
        name: entry.filename,
        size: entry.uncompressedSize,
        read: async () => decoder.decode(await entry.getData(new Uint8ArrayWriter())),
      };
    }
  }

  let files: Map<string, string> | undefined;
  try {
    files = await readEntries(entries(), MAX_METADATA_BYTES);
  } catch {
    return undefined;
  } finally {
    await reader.close();
  }
  if (!files) return undefined;
  if (!folder) return { files, base: '' };
  return {
    files: new Map([...files].map(([k, v]) => [k.slice(folder!.length + 1), v])),
    base: folder,
  };
}
