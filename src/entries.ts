/** Adapters supply lazy readers so package assets and marker bodies stay untouched. */
export interface PackageEntry {
  name: string;
  size?: number;
  read(): Promise<string>;
}

export async function readEntries(
  entries: AsyncIterable<PackageEntry>,
  remaining = Infinity,
): Promise<Map<string, string> | undefined> {
  const files = new Map<string, string>();
  for await (const entry of entries) {
    const { name } = entry;
    if (/(^|\/)(xAPI|sendStatement)\.js$/.test(name)) {
      files.set(name, '');
    } else if (/\.(xml|crs|au|des|cst|ort|pre)$/i.test(name)) {
      remaining -= entry.size ?? 0;
      if (remaining < 0 || files.has(name)) return undefined;
      files.set(name, await entry.read());
    }
  }
  return files;
}
