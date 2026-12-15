import { createInterface } from 'node:readline';
import { isAbsolute } from 'node:path';
import { summaryJson } from './project.mjs';
import { parsePath, parsePathJson } from '../dist/node.js';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const request = JSON.parse(line);
  if (![2, 3, 4].includes(request?.protocol) || typeof request.path !== 'string'
      || !isAbsolute(request.path) || Object.keys(request).length !== 2) {
    throw new Error('Expected a protocol 2, 3 or 4 request with an absolute path');
  }
  if (request.protocol === 4) console.log(await parsePathJson(request.path));
  else console.log(await summaryJson(await parsePath(request.path), request.protocol, () => parsePathJson(request.path)));
}
