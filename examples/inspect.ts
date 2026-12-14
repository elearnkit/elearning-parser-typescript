// Run with Node.js 24 after building the library.
import { parsePath } from '@elearnkit/elearning-parser/node';
import type { ParseResult } from '@elearnkit/elearning-parser/core';

const path = process.argv[2];
if (!path) throw new Error('Usage: node examples/inspect.ts <path to ZIP or directory>');
const result: ParseResult = await parsePath(path);
if ('error' in result) {
  console.error(result.error, result.errors);
  process.exitCode = 1;
} else {
  console.log(result.moduleType, result.title, result.launchUrl);
  if (result.errors.length) process.exitCode = 1;
  console.log(result.errors, result.warnings);
}
