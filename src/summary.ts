import { parseCmi5, parseTinCan } from './activities.ts';
import { parseAicc } from './aicc.ts';
import { parseScorm } from './scorm.ts';
import { failure, type ParseResult } from './types.ts';
export type * from './types.ts';

/** Inspect decoded, package-relative file entries without reading the filesystem. */
export function parsePackage(files: ReadonlyMap<string, string>): ParseResult {
  if (files.has('imsmanifest.xml')) return parseScorm(files);
  if (files.has('cmi5.xml')) return parseCmi5(files.get('cmi5.xml')!, 'cmi5.xml');
  const aicc = parseAicc(files);
  if (aicc) return aicc;
  if (files.has('tincan.xml')) return parseTinCan(files.get('tincan.xml')!, 'tincan.xml');
  return failure('DETECTION');
}
