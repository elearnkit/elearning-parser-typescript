/**
 * Parse ZIP bytes or a browser File locally. No upload is required.
 * Use parseZip for a summary or parseZipJson for full JSON.
 *
 * @module
 */

import { BlobReader, Uint8ArrayReader } from '@zip.js/zip.js';
import { parsePackage, parsePackageJson } from './core.ts';
import { readArchive } from './archive.ts';
import { failure, type ParseResult } from './types.ts';

/** Inspect a browser File, Blob, ArrayBuffer, Uint8Array or Node Buffer entirely locally. */
async function archive(input: Blob | Uint8Array | ArrayBuffer) {
  const source =
    input instanceof Blob
      ? new BlobReader(input)
      : new Uint8ArrayReader(input instanceof Uint8Array ? input : new Uint8Array(input));
  return readArchive(source);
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
