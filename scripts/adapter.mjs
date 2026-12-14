import { createInterface } from 'node:readline';
import { isAbsolute } from 'node:path';
import { parsePath } from '../dist/node.js';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const request = JSON.parse(line);
  if (request?.protocol !== 2 || typeof request.path !== 'string'
      || !isAbsolute(request.path) || Object.keys(request).length !== 2) {
    throw new Error('Expected a protocol 2 request with an absolute path');
  }
  console.log(JSON.stringify(await parsePath(request.path)));
}
