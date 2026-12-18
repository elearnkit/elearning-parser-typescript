import { lomPath } from './scorm.ts';
import { xml } from './xml.ts';

export interface PackageEntry {
  name: string;
  size?: number;
  read(limit: number): Promise<string | undefined>;
}

/** Index names first. Never open an entry on the strength of an XML reference alone. */
export async function readEntries(
  entries: AsyncIterable<PackageEntry>,
  remaining = 16 * 1024 * 1024,
  archivePrefix?: () => string,
  maxManifestSize = Infinity,
): Promise<Map<string, string> | undefined> {
  const index = new Map<string, PackageEntry>();
  for await (const entry of entries) {
    if (!/(?:\.(xml|crs|au|des|cst|ort|pre)|(?:^|\/)(xAPI|sendStatement)\.js)$/i.test(entry.name)) continue;
    if (index.has(entry.name)) return;
    index.set(entry.name, entry);
  }
  const files = new Map<string, string>();
  const base = archivePrefix?.() ?? '';
  const readers = new Map<string, PackageEntry>();
  for (const [path, entry] of index) {
    const name = path.slice(base.length);
    // ZIP members are read by identity. Preserve literal dot segments for exact
    // XML references without relaxing path checks for filesystem or remote reads.
    const exactXml = archivePrefix !== undefined && /\.xml$/i.test(name);
    if (name.includes('\\') || name.split('/').some(p => !p || p === '..' || (p === '.' && !exactXml))) continue;
    if (name === 'xAPI.js' || name === 'sendStatement.js') files.set(name, '');
    else readers.set(name, entry);
  }
  async function load(name: string): Promise<boolean> {
    const entry = readers.get(name);
    if (!entry || files.has(name)) return true;
    const limit = ['imsmanifest.xml', 'cmi5.xml', 'tincan.xml'].includes(name)
      ? Math.min(remaining, maxManifestSize) : remaining;
    if ((entry.size ?? 0) > limit) return false;
    const value = await entry.read(limit);
    if (value === undefined) return false;
    const bytes = entry.size ?? new TextEncoder().encode(value).byteLength;
    if (bytes > limit) return false;
    remaining -= bytes;
    files.set(name, value);
    return true;
  }
  if (readers.has('imsmanifest.xml')) {
    if (!await load('imsmanifest.xml')) return;
    const root = xml(files.get('imsmanifest.xml')!);
    // Match the full binding even under file elements without normalized child names.
    for (const meta of root?.descendants(node => node.name.toLowerCase() === 'metadata') ?? []) {
      // The full binding uses the last child or the attribute without trimming.
      const children = meta.children.filter(c => c.name.toLowerCase() === 'location');
      const exact = children.at(-1)?.text ??
        Object.entries(meta.attr).filter(([key]) => key.toLowerCase() === 'location').at(-1)?.[1];
      if (exact && /\.xml$/i.test(exact) && !await load(exact)) return;
      for (const child of children) {
        const path = lomPath(child.text.trim());
        if (path && !await load(path)) return;
      }
    }
  } else if (readers.has('cmi5.xml')) {
    if (!await load('cmi5.xml')) return;
  } else {
    const names = new Map(Array.from(readers.keys(), p => [p.toLowerCase(), p]));
    for (const key of names.keys()) {
      if (key.includes('/') || !key.endsWith('.crs')) continue;
      const stem = key.slice(0, -4);
      if (!['.au', '.des', '.cst'].every(ext => names.has(stem + ext))) continue;
      for (const ext of ['.crs', '.au', '.des', '.cst', '.ort', '.pre']) {
        const name = names.get(stem + ext);
        if (name && !await load(name)) return;
      }
      return files;
    }
    if (!await load('tincan.xml')) return;
  }
  return files;
}
