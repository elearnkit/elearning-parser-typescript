import { BlobReader, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { parsePackage } from './core.ts';
import { readEntries, type PackageEntry } from './entries.ts';
import { failure, type ParseResult } from './types.ts';

const MAX_METADATA_BYTES = 16 * 1024 * 1024;

/** Inspect a browser File, Blob, ArrayBuffer, Uint8Array or Node Buffer entirely locally. */
export async function parseZip(input: Blob | Uint8Array | ArrayBuffer): Promise<ParseResult> {
  const source = input instanceof Blob
    ? new BlobReader(input)
    : new Uint8ArrayReader(input instanceof Uint8Array ? input : new Uint8Array(input));
  const reader = new ZipReader(source, { useWebWorkers: false, checkSignature: true });
  async function* entries(): AsyncGenerator<PackageEntry> {
    const decoder = new TextDecoder();
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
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
    return failure('PARSE');
  } finally {
    await reader.close();
  }
  return files ? parsePackage(files) : failure('PARSE');
}
