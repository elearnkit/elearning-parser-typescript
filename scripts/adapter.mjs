import { createInterface } from 'node:readline';
import { isAbsolute } from 'node:path';
import { project } from './project.mjs';
import { parsePath } from '../dist/node.js';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const request = JSON.parse(line);
  if (![2, 3].includes(request?.protocol) || typeof request.path !== 'string'
      || !isAbsolute(request.path) || Object.keys(request).length !== 2) {
    throw new Error('Expected a protocol 2 or 3 request with an absolute path');
  }
  console.log(JSON.stringify(project(await parsePath(request.path), request.protocol)));
}
