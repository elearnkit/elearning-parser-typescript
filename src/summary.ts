import { manifestLimit } from './limits.ts';
import { parseCmi5, parseTinCan } from './activities.ts';
import { parseAicc } from './aicc.ts';
import { parseScorm, scormHeader } from './scorm.ts';
import { failure, type ModuleType, type ParseResult } from './types.ts';
export type * from './types.ts';

/** Detect the package without loading related files or validating the course. */
export function detectModuleType(files: ReadonlyMap<string, string>): ModuleType | undefined {
  if (files.has('imsmanifest.xml')) {
    const header = scormHeader(files.get('imsmanifest.xml')!);
    return header && (header.legacy ? 'SCORM_12' : 'SCORM_2004');
  }
  if (files.has('cmi5.xml')) return 'CMI5';
  const keys = [...files.keys()].filter(name => !name.includes('/')).map(name => name.toLowerCase());
  if (keys.some(p => p.endsWith('.au')) && keys.some(p => p.endsWith('.crs'))) return 'AICC';
  if (files.has('tincan.xml')) return 'XAPI';
}

/** Per-parse settings for manifest limits and package size reporting. */
export interface ParserOptions {
  /** Optional byte cap for SCORM, cmi5 and xAPI manifests. Remote metadata also shares a 16 MiB budget. */
  readonly maxManifestSize?: number;
  /** Request sizeOnDisk for SCORM via FileAccess.totalSize. Decoded maps ignore this option. */
  readonly calculateModuleSize?: boolean;
}

/** Inspect decoded, package-relative file entries without reading the filesystem. */
export function parsePackage(files: ReadonlyMap<string, string>, options: ParserOptions = {},
                             validate = true): ParseResult {
  const limit = manifestLimit(options.maxManifestSize);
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
