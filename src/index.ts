import { BlobReader, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { parseCmi5, parseTinCan } from './activities.js';
import { parseAicc } from './aicc.js';
import { parseScorm } from './scorm.js';
import { failure, type ParseResult } from './types.js';
export type * from './types.js';

/** Inspect decoded, package-relative file entries without reading the filesystem. */
export function parsePackage(files: ReadonlyMap<string, string>): ParseResult {
  if (files.has('imsmanifest.xml')) return parseScorm(files);
  if (files.has('cmi5.xml')) return parseCmi5(files.get('cmi5.xml')!, 'cmi5.xml');
  const aicc = parseAicc(files);
  if (aicc) return aicc;
  if (files.has('tincan.xml')) return parseTinCan(files.get('tincan.xml')!, 'tincan.xml');
  return failure('DETECTION');
}

/** Inspect a browser File, Blob, ArrayBuffer, Uint8Array or Node Buffer entirely locally. */
export async function parseZip(input: Blob | Uint8Array | ArrayBuffer): Promise<ParseResult> {
  const source = input instanceof Blob
    ? new BlobReader(input)
    : new Uint8ArrayReader(input instanceof Uint8Array ? input : new Uint8Array(input));
  const reader = new ZipReader(source, { useWebWorkers: false, checkSignature: true });
  const files = new Map<string, string>();
  const decoder = new TextDecoder();
  let remaining = 16 * 1024 * 1024;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
      const name = entry.filename;
      if (name === 'xAPI.js' || name === 'sendStatement.js') {
        files.set(name, '');
      } else if (/\.(xml|crs|au|des|cst)$/i.test(name)) {
        remaining -= entry.uncompressedSize;
        if (remaining < 0 || files.has(name)) return failure('PARSE');
        const data = await entry.getData(new Uint8ArrayWriter());
        files.set(name, decoder.decode(data));
      }
    }
  } catch {
    return failure('PARSE');
  } finally {
    await reader.close();
  }
  return parsePackage(files);
}
