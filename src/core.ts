/**
 * Detect and parse decoded files in memory. Map package-relative paths to text.
 * Use parsePackage for a summary or parsePackageJson for the full result.
 *
 * @module
 */

export * from './summary.ts';
export { parsePackageJson, parseOnlyJson, validatePackageJson } from './full.ts';
