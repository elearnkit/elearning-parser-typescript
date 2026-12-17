import { manifestLimit } from './limits.ts';
import { detectModuleType, type ParserOptions } from './core.ts';
import { decode, parseRemoteJson, type FileAccess } from './remote.ts';

/** Immediate or asynchronous plugin result. */
export type MaybePromise<T> = T | Promise<T>;
/** Identify a format or return null or undefined to try the next detector. */
export type Detector = (access: FileAccess) => MaybePromise<string | undefined | null>;
/** Read a detected package and return its serialized result. */
export type Parser = (access: FileAccess, options: ParserOptions) => MaybePromise<string>;

/** Registration handle for one format detector. */
export interface DetectorPlugin {
  /** Display name of this detector. */
  readonly name: string;
  /** Higher priorities run first. Ties preserve registration order. */
  readonly priority: number;
  /** Return a format identifier on a match or null or undefined to continue. */
  readonly detect: Detector;
}

/** Format selection failed or the selected format has no matching parser. */
export class DetectionError extends Error {}

/** Snapshot one listing and share the SCORM manifest between detection and parsing. */
class Package implements FileAccess {
  readonly root: string;
  private names?: Promise<string[]>;
  private readonly limit: number;
  private manifest?: string;
  private edition?: string;
  selected?: string;

  constructor(private source: FileAccess, options: ParserOptions) {
    this.limit = Math.min(manifestLimit(options.maxManifestSize) ?? Infinity, 16 * 1024 * 1024);
    this.root = source.root;
  }

  private async snapshot(): Promise<string[]> {
    const names: string[] = [];
    for await (const path of await this.source.listFiles('')) names.push(path);
    return names;
  }

  async listFiles(directory: string) {
    if (directory) return this.source.listFiles(directory);
    this.names ??= this.snapshot().catch(error => {
      this.names = undefined;
      throw error;
    });
    const names = await this.names;
    const kind = this.selected;
    if (!kind || kind.startsWith('SCORM')) return [...names];
    if (kind === 'AICC') return names.filter(p => !/\.xml$/i.test(p));
    const target = kind === 'CMI5' ? 'cmi5.xml' : 'tincan.xml';
    return names.filter(p => [target, 'xAPI.js', 'sendStatement.js'].includes(p));
  }

  open(path: string) {
    if (path === 'imsmanifest.xml' && this.manifest !== undefined) return this.manifest;
    return this.source.open(path);
  }

  fileExists(path: string) { return this.source.fileExists(path); }
  totalSize() { return this.source.totalSize?.(); }

  async scorm() {
    if (this.edition) return this.edition;
    const name = 'imsmanifest.xml';
    for await (const path of await this.listFiles('')) {
      if (path !== name) continue;
      const limit = this.limit;
      const text = await decode(await this.source.open(name), limit);
      if (text === undefined || new TextEncoder().encode(text).byteLength > limit) {
        throw new DetectionError('Manifest exceeds the configured limit');
      }
      this.manifest = text;
      const kind = detectModuleType(new Map([[name, text]]));
      if (!kind) throw new DetectionError('Unrecognized SCORM manifest');
      this.edition = kind;
      return kind;
    }
  }
}

async function names(access: FileAccess) {
  const result = new Set<string>();
  for await (const path of await access.listFiles('')) result.add(path);
  return result;
}

/** Instance-local detector chain and parser dispatch for caller-owned storage. */
export class ParserRegistry {
  private readonly detectors: DetectorPlugin[] = [];
  private readonly parsers = new Map<string, Parser | undefined>();

  constructor() {
    for (const kind of ['SCORM_12', 'SCORM_2004', 'CMI5', 'AICC', 'XAPI']) {
      this.parsers.set(kind, undefined);
    }
    this.registerDetector('SCORM', 100, access =>
      (access instanceof Package ? access : new Package(access, {})).scorm());
    this.registerDetector('cmi5', 90, async a => (await names(a)).has('cmi5.xml') ? 'CMI5' : undefined);
    this.registerDetector('AICC', 80, async a => {
      const paths = [...await names(a)].filter(p => !p.includes('/'));
      return paths.some(p => /\.crs$/i.test(p)) && paths.some(p => /\.au$/i.test(p)) ? 'AICC' : undefined;
    });
    this.registerDetector('Tin Can', 40, async a => (await names(a)).has('tincan.xml') ? 'XAPI' : undefined);
  }

  /** List detectors in execution order, highest priority first. */
  get plugins(): readonly DetectorPlugin[] { return [...this.detectors]; }

  /** Register a detector and return its handle for later removal. */
  registerDetector(name: string, priority: number, detect: Detector): DetectorPlugin {
    if (!Number.isSafeInteger(priority) || typeof detect !== 'function') throw new TypeError('Invalid detector');
    const plugin = Object.freeze({ name, priority, detect });
    this.detectors.push(plugin);
    this.detectors.sort((a, b) => b.priority - a.priority);
    return plugin;
  }

  /** Remove a detector by handle and report whether it was registered. */
  unregisterDetector(plugin: DetectorPlugin): boolean {
    const i = this.detectors.indexOf(plugin);
    if (i < 0) return false;
    this.detectors.splice(i, 1);
    return true;
  }

  /** Set or replace the parser for a detected format. */
  registerParser(kind: string, parse: Parser): void {
    if (!kind || typeof parse !== 'function') throw new TypeError('Expected a module type and parser');
    this.parsers.set(kind, parse);
  }

  /** Remove the parser for a format and report whether it was registered. */
  unregisterParser(kind: string): boolean { return this.parsers.delete(kind); }

  /** Stop at the first detector to return a format. */
  private async select(pkg: Package): Promise<string> {
    for (const plugin of this.plugins) {
      const kind = await plugin.detect(pkg);
      if (kind != null) return kind;
    }
    throw new DetectionError('No detector matched the package');
  }

  /** Return the first matching format or fail if no detector matches. */
  async detect(access: FileAccess, options: ParserOptions = {}): Promise<string> {
    return this.select(new Package(access, options));
  }

  /** Detect the format and invoke its registered JSON parser. */
  async parseJson(access: FileAccess, options: ParserOptions = {}): Promise<string> {
    const pkg = new Package(access, options);
    const kind = await this.select(pkg);
    if (!this.parsers.has(kind)) throw new DetectionError('No parser registered for ' + kind);
    const parser = this.parsers.get(kind);
    if (parser) return parser(access, options);
    if (kind.startsWith('SCORM_') && await pkg.scorm() !== kind) {
      throw new DetectionError('Selected SCORM type conflicts with manifest');
    }
    pkg.selected = kind;
    return parseRemoteJson(pkg, options);
  }
}
