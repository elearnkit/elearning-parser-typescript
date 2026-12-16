import { createInterface } from 'node:readline';
import { detectModuleType, parseOnlyJson, validatePackageJson } from '../dist/core.js';

for await (const line of createInterface({ input: process.stdin })) {
  const files = new Map(Object.entries(JSON.parse(line)));
  console.log(JSON.stringify([detectModuleType(files), parseOnlyJson(files), validatePackageJson(files)]));
}
