import { parsePackage, type ParserOptions } from './core.ts';
import { render } from './full.ts';
import { readEntries, type PackageEntry } from './entries.ts';
import { failure, type ParseResult } from './types.ts';
import { parseZip, parseZipJson } from './zip.ts';

type Paths = Iterable<string> | AsyncIterable<string>;
type Contents = ReadableStream<Uint8Array> | string | Uint8Array | ArrayBuffer | Blob;

/** An unpacked course in caller-managed storage. Supply package-relative names. */
export interface PackageStorage {
  /** List file names using forward slashes, including nested metadata files. */
  list(): Paths | Promise<Paths>;
  /** Read one of the listed files as text or UTF-8 data. */
  read(path: string): Contents | Promise<Contents>;
}

/** Caller-owned package. All names are relative to root and use forward slashes. */
export interface FileAccess {
  readonly root: string;
  listFiles(directory: string): Paths | Promise<Paths>;
  fileExists(path: string): boolean | Promise<boolean>;
  open(path: string): Contents | Promise<Contents>;
  fileExistsBatch?(paths: string[]): Promise<Map<string, boolean>>;
  totalSize?(): number | undefined | Promise<number | undefined>;
  prefetchCommonFiles?(): void | Promise<void>;
  clearCaches?(): void | Promise<void>;
}

/** Resolve a storage key. Parser requests themselves always use relative paths. */
export function fullPath(access: FileAccess, path: string): string {
  if (path.startsWith('/')) return path.slice(1);
  return access.root ? access.root + '/' + path : path;
}

export async function fileExistsBatch(access: FileAccess, paths: Iterable<string>): Promise<Map<string, boolean>> {
  const unique = new Set(paths);
  if (access.fileExistsBatch) return access.fileExistsBatch([...unique]);
  const result = new Map<string, boolean>();
  for (const name of unique) result.set(name, await access.fileExists(name));
  return result;
}

export async function decode(data: Contents, limit: number): Promise<string | undefined> {
  if (typeof data === 'string') return data;
  const decoder = new TextDecoder();
  if (data instanceof Blob) data = data.stream();
  if ('getReader' in data) {
    const reader = data.getReader();
    let result = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return result + decoder.decode();
        limit -= value.byteLength;
        if (limit < 0) {
          await reader.cancel();
          return;
        }
        result += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }
  }
  if (data.byteLength <= limit) return decoder.decode(data);
}

async function* entries(storage: PackageStorage | FileAccess): AsyncGenerator<PackageEntry> {
  const names = 'listFiles' in storage ? storage.listFiles('') : storage.list();
  for await (const name of await names) {
    yield {
      name,
      read: async limit => decode(await ('listFiles' in storage ? storage.open(name) : storage.read(name)), limit),
    };
  }
}

/** Inspect unpacked storage without a provider SDK. Listing and read failures propagate. */
export async function parseRemote(storage: PackageStorage | FileAccess): Promise<ParseResult> {
  const files = await readEntries(entries(storage));
  return files ? parsePackage(files) : failure('PARSE');
}

/** Consume a ZIP response obtained by the caller. HTTP failures reject the promise. */
export async function parseRemoteZip(response: Response): Promise<ParseResult> {
  if (!response.ok) throw new Error('ZIP request failed with HTTP ' + response.status);
  return parseZip(await response.blob());
}

/** Inspect unpacked storage without a provider SDK. Listing and read failures propagate. */
export async function parseRemoteJson(storage: PackageStorage | FileAccess,
                                      options: ParserOptions = {}): Promise<string> {
  const limit = options.maxManifestSize;
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new RangeError('maxManifestSize must be a nonnegative byte count');
  }
  const files = await readEntries(entries(storage), undefined, undefined, limit);
  if (!files) return '{"error":"PARSE","validation":null}';
  let size = -1;
  if (options.calculateModuleSize && files.has('imsmanifest.xml') && 'listFiles' in storage) {
    try {
      const bytes = await storage.totalSize?.();
      if (bytes !== undefined && Number.isSafeInteger(bytes) && bytes >= 0) size = bytes;
    } catch {
      // Java treats size lookup failures as unknown size.
    }
  }
  return render(files, 'listFiles' in storage ? storage.root : '', options, 'full', size);
}

/** Consume a ZIP response obtained by the caller. HTTP failures reject the promise. */
export async function parseRemoteZipJson(response: Response): Promise<string> {
  if (!response.ok) throw new Error('ZIP request failed with HTTP ' + response.status);
  return parseZipJson(await response.blob());
}
