import { BlobReader, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { parsePackage, parsePackageJson } from './core.ts';
import { readEntries, type PackageEntry } from './entries.ts';
import { failure, type ParseResult } from './types.ts';

const MAX_METADATA_BYTES = 16 * 1024 * 1024;

/** Inspect a browser File, Blob, ArrayBuffer, Uint8Array or Node Buffer entirely locally. */
async function archive(input: Blob | Uint8Array | ArrayBuffer) {
  const source =
    input instanceof Blob
      ? new BlobReader(input)
      : new Uint8ArrayReader(input instanceof Uint8Array ? input : new Uint8Array(input));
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

/** Parse a local ZIP, including a File from a browser file input. */
export async function parseZip(input: Blob | Uint8Array | ArrayBuffer): Promise<ParseResult> {
  const data = await archive(input);
  return data ? parsePackage(data.files) : failure('PARSE');
}

/** Return complete compact JSON without uploading the ZIP. */
export async function parseZipJson(input: Blob | Uint8Array | ArrayBuffer): Promise<string> {
  const data = await archive(input);
  return data ? parsePackageJson(data.files, data.base) : '{"error":"PARSE","validation":null}';
}
