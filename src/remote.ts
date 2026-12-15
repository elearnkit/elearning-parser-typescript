import { parsePackage, parsePackageJson } from './core.ts';
import { readEntries, type PackageEntry } from './entries.ts';
import { failure, type ParseResult } from './types.ts';
import { parseZip, parseZipJson } from './zip.ts';

type Paths = Iterable<string> | AsyncIterable<string>;
type Contents = string | Uint8Array | ArrayBuffer | Blob;

/** An unpacked course in caller-managed storage. Supply package-relative names. */
export interface PackageStorage {
  /** List file names using forward slashes, including nested metadata files. */
  list(): Paths | Promise<Paths>;
  /** Read one of the listed files as text or UTF-8 data. */
  read(path: string): Contents | Promise<Contents>;
}

async function* entries(storage: PackageStorage): AsyncGenerator<PackageEntry> {
  const decoder = new TextDecoder();
  for await (const name of await storage.list()) {
    yield {
      name,
      read: async () => {
        const data = await storage.read(name);
        if (typeof data === 'string') return data;
        if (data instanceof Blob) return data.text();
        return decoder.decode(data);
      },
    };
  }
}

/** Inspect unpacked storage without a provider SDK. Listing and read failures propagate. */
export async function parseRemote(storage: PackageStorage): Promise<ParseResult> {
  const files = await readEntries(entries(storage));
  return files ? parsePackage(files) : failure('PARSE');
}

/** Consume a ZIP response obtained by the caller. HTTP failures reject the promise. */
export async function parseRemoteZip(response: Response): Promise<ParseResult> {
  if (!response.ok) throw new Error('ZIP request failed with HTTP ' + response.status);
  return parseZip(await response.blob());
}

/** Inspect unpacked storage without a provider SDK. Listing and read failures propagate. */
export async function parseRemoteJson(storage: PackageStorage): Promise<string> {
  const files = await readEntries(entries(storage));
  return files ? parsePackageJson(files) : '{"error":"PARSE","validation":null}';
}

/** Consume a ZIP response obtained by the caller. HTTP failures reject the promise. */
export async function parseRemoteZipJson(response: Response): Promise<string> {
  if (!response.ok) throw new Error('ZIP request failed with HTTP ' + response.status);
  return parseZipJson(await response.blob());
}
