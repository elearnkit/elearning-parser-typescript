import { parseCmi5, parseTinCan } from './activities.ts';
import { parseAicc } from './aicc.ts';
import { parseScorm, scormHeader } from './scorm.ts';
import { failure, type ModuleType, type ParseResult } from './types.ts';
export type * from './types.ts';

/** Detect the package without loading related files or validating the course. */
export function detectModuleType(files: ReadonlyMap<string, string>): ModuleType | undefined {
  const names = new Map([...files.keys()].map(name => [name.toLowerCase(), name]));
  const manifest = names.get('imsmanifest.xml');
  if (manifest) {
    const header = scormHeader(files.get(manifest)!);
    return header && (header.legacy ? 'SCORM_12' : 'SCORM_2004');
  }
  if (names.has('cmi5.xml')) return 'CMI5';
  const keys = [...names.keys()];
  if (keys.some(p => p.endsWith('.au')) && keys.some(p => p.endsWith('.crs'))) return 'AICC';
  if (names.has('tincan.xml')) return 'XAPI';
}

export interface ParserOptions {
  readonly maxManifestSize?: number;
  readonly calculateModuleSize?: boolean;
}

/** Inspect decoded, package-relative file entries without reading the filesystem. */
export function parsePackage(files: ReadonlyMap<string, string>, options: ParserOptions = {},
                             validate = true): ParseResult {
  const limit = options.maxManifestSize;
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new RangeError('maxManifestSize must be a nonnegative byte count');
  }
  const oversized = (name: string) => limit !== undefined &&
    new TextEncoder().encode(files.get(name)!).byteLength > limit;
  if (files.has('imsmanifest.xml')) {
    return oversized('imsmanifest.xml') ? failure('PARSE') : parseScorm(files, validate);
  }
  if (files.has('cmi5.xml')) {
    return oversized('cmi5.xml') ? failure('PARSE') : parseCmi5(files.get('cmi5.xml')!, 'cmi5.xml');
  }
  const aicc = parseAicc(files);
  if (aicc) return aicc;
  if (files.has('tincan.xml')) {
    return oversized('tincan.xml') ? failure('PARSE') : parseTinCan(files.get('tincan.xml')!, 'tincan.xml');
  }
  return failure('DETECTION');
}
