// Exercise the public entry points without any filesystem or provider SDK.
import { parsePackage } from '@elearnkit/elearning-parser/core';
import { parseZip } from '@elearnkit/elearning-parser/zip';
import { parseRemote, parseRemoteZip } from '@elearnkit/elearning-parser/remote';
import { course } from '../package.mjs';

export async function verify(bytes) {
  const fromCore = parsePackage(course);
  if (fromCore.moduleType !== 'SCORM_12' || fromCore.title !== 'Plumes & pétales' ||
      fromCore.description !== 'Identify a sparrow' || fromCore.errors.length) {
    throw new Error('Core metadata did not match the course');
  }
  const storage = {
    list: async () => course.keys(),
    read: async name => {
      if (name === 'birds.html') throw new Error('Unexpected asset read');
      return new TextEncoder().encode(course.get(name));
    },
  };
  for (const [source, actual] of [
    ['bytes', await parseZip(bytes)],
    ['blob', await parseZip(new Blob([bytes]))],
    ['objects', await parseRemote(storage)],
    ['response', await parseRemoteZip(new Response(bytes))],
  ]) {
    if (JSON.stringify(actual) !== JSON.stringify(fromCore)) {
      throw new Error(source + ' result differed from core: ' + JSON.stringify(actual));
    }
  }
}
