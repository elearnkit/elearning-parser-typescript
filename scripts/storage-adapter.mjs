import { createInterface } from 'node:readline';
import { CachedFileAccess, parseRemoteJson, ParserRegistry } from '../dist/index.js';

for await (const line of createInterface({ input: process.stdin })) {
  const [root, files, fail, options] = JSON.parse(line);
  const reads = [];
  const failure = new Error('storage unavailable');
  const access = {
    root,
    totalSize: () => Object.values(files).reduce((n, bytes) => n + bytes.length, 0),
    listFiles: dir => Object.keys(files).filter(p => !dir || p.startsWith(dir + '/')),
    fileExists: path => Object.hasOwn(files, path),
    open(path) {
      reads.push(path);
      if (path === fail) throw failure;
      return new Blob([Uint8Array.from(files[path])]).stream();
    },
  };
  async function cached() {
    const cache = new CachedFileAccess(access);
    const first = await parseRemoteJson(cache, options);
    const opened = reads.length;
    if (await parseRemoteJson(cache, options) !== first || reads.length !== opened) {
      throw new Error('Cache changed output or reopened metadata');
    }
    if (!options.clear) return first;
    await cache.clearCaches();
    return parseRemoteJson(cache, options);
  }
  const parse = options.cache ? cached() : options.registry ? new ParserRegistry().parseJson(access, options)
    : parseRemoteJson(access, options);
  const wire = await parse.catch(error => {
    if (error !== failure) throw error;
    return null;
  });
  console.log(JSON.stringify([wire, reads]));
}
