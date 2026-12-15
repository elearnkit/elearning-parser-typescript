// Copied into each clean consumer with a call containing the same fixture bytes.
import { parseZip as parseRootZip, type Diagnostic, type ParseResult } from '@elearnkit/elearning-parser';
import { parsePackage } from '@elearnkit/elearning-parser/core';
import { parseZip } from '@elearnkit/elearning-parser/zip';
import { parseRemote, parseRemoteZip, type PackageStorage } from '@elearnkit/elearning-parser/remote';

async function check(files: Map<string, string>, bytes: Uint8Array<ArrayBuffer>) {
  const storage: PackageStorage = {
    list: () => files.keys(),
    read: name => files.get(name)!,
  };
  const results: ParseResult[] = [
    parsePackage(files),
    await parseRootZip(bytes),
    await parseZip(new Blob([bytes])),
    await parseRemote(storage),
    await parseRemoteZip(new Response(bytes)),
  ];
  for (const result of results) {
    const issues: Diagnostic[] = result.diagnostics;
    if ('error' in result || issues.length || result.moduleType !== 'SCORM_12' ||
        result.title !== 'Plumes & pétales' || result.description !== 'Identify a sparrow' ||
        result.details.masteryScores.intro !== 75) {
      throw new Error('Package consumer returned unexpected metadata: ' + JSON.stringify(result));
    }
  }
  const failure = parsePackage(new Map());
  if (!('error' in failure) || failure.error !== 'DETECTION') throw new Error('Expected detection failure');
}
