import type { FileAccess } from './remote.ts';

type Entry = boolean | readonly string[] | Uint8Array;

/** A bounded, per-package LRU. Stream cancellation never publishes a partial entry. */
export class CachedFileAccess implements FileAccess {
  private readonly entries = new Map<string, Entry>();
  private bytes = 0;
  private hits = 0;
  private misses = 0;
  private epoch = 0;

  /** Wrap a provider with up to 128 entries and 16 MiB of file bodies by default. */
  constructor(private readonly source: FileAccess, private readonly maxEntries = 128,
              private readonly maxBytes = 16 * 1024 * 1024) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 ||
        !Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError('Invalid cache limits');
  }

  /** Storage prefix used to resolve package-relative paths. */
  get root(): string { return this.source.root; }
  /** Snapshot of cache hits, misses, entry count and cached file body bytes. */
  get statistics(): { hits: number; misses: number; entries: number; bytes: number } {
    return { hits: this.hits, misses: this.misses, entries: this.entries.size, bytes: this.bytes };
  }

  /** Promote hits to the most recently used position. */
  private lookup(key: string): Entry | undefined {
    const item = this.entries.get(key);
    if (item === undefined) this.misses++;
    else {
      this.hits++;
      this.entries.delete(key);
      this.entries.set(key, item);
    }
    return item;
  }

  /** Remove an entry and adjust the byte count. */
  private remove(key: string) {
    const value = this.entries.get(key);
    if (value instanceof Uint8Array) this.bytes -= value.byteLength;
    this.entries.delete(key);
  }

  /** Store an entry only if the cache has not been cleared during the read. */
  private put(key: string, item: Entry, epoch: number) {
    if (epoch !== this.epoch) return;
    this.remove(key);
    this.entries.set(key, item);
    if (item instanceof Uint8Array) this.bytes += item.byteLength;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      this.remove(this.entries.keys().next().value!);
    }
  }

  /** Check whether a package-relative file exists. */
  async fileExists(path: string): Promise<boolean> {
    const key = 'exists:' + path;
    const cached = this.lookup(key);
    if (typeof cached === 'boolean') return cached;
    const epoch = this.epoch;
    const value = await this.source.fileExists(path);
    this.put(key, value, epoch);
    return value;
  }

  /** List files recursively. An empty directory selects the whole package. */
  async listFiles(directory: string): Promise<readonly string[]> {
    const key = 'list:' + directory;
    const cached = this.lookup(key);
    if (Array.isArray(cached)) return cached;
    const epoch = this.epoch;
    const names: string[] = [];
    for await (const path of await this.source.listFiles(directory)) names.push(path);
    this.put(key, Object.freeze(names), epoch);
    return names;
  }

  /** Read a file, caching streamed bytes only after a complete read. */
  async open(path: string): Promise<Uint8Array | ReadableStream<Uint8Array>> {
    const key = 'body:' + path;
    const cached = this.lookup(key);
    if (cached instanceof Uint8Array) return cached.slice();
    const epoch = this.epoch;
    const value = await this.source.open(path);
    const input = value instanceof Blob ? value.stream() : value;
    const limit = this.maxBytes;
    if (typeof input === 'string' || !('getReader' in input)) {
      const bytes = typeof input === 'string' ? new TextEncoder().encode(input) :
        input instanceof Uint8Array ? input : new Uint8Array(input);
      if (bytes.byteLength <= limit) this.put(key, new Uint8Array(bytes), epoch);
      return bytes;
    }
    const reader = input.getReader();
    const save = (bytes: Uint8Array) => this.put(key, bytes, epoch);
    let chunks: Uint8Array[] | undefined = [];
    let size = 0;
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const part = await reader.read();
          if (part.done) {
            if (chunks) {
              const bytes = new Uint8Array(size);
              let offset = 0;
              for (const chunk of chunks) {
                bytes.set(chunk, offset);
                offset += chunk.byteLength;
              }
              save(bytes);
            }
            reader.releaseLock();
            controller.close();
          } else {
            size += part.value.byteLength;
            if (size > limit) chunks = undefined;
            else if (part.value.byteLength) chunks?.push(new Uint8Array(part.value));
            controller.enqueue(part.value);
          }
        } catch (error) {
          chunks = undefined;
          reader.releaseLock();
          throw error;
        }
      },
      async cancel(reason) {
        chunks = undefined;
        try { await reader.cancel(reason); } finally { reader.releaseLock(); }
      },
    }, { highWaterMark: 0 });
  }

  /** Return the package size in bytes when available. */
  totalSize(): number | undefined | Promise<number | undefined> { return this.source.totalSize?.(); }
  /** Ask the provider to preload commonly used metadata. */
  prefetchCommonFiles(): void | Promise<void> { return this.source.prefetchCommonFiles?.(); }
  /** Discard cached data and forward the request to the provider. */
  async clearCaches() {
    this.epoch++;
    this.entries.clear();
    this.bytes = 0;
    await this.source.clearCaches?.();
  }
}
