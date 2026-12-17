/**
 * Inspect SCORM, AICC, cmi5 and xAPI packages without executing course content.
 * Use parseZip for a summary or parseZipJson for full metadata and validation.
 *
 * @module
 */

export * from './core.ts';
export { parseZip, parseZipJson } from './zip.ts';
export { parseRemote, parseRemoteZip, parseRemoteJson, parseRemoteZipJson, fileExistsBatch, fullPath, type FileAccess, type PackageStorage, type Paths, type Contents } from './remote.ts';
export { ParserRegistry, DetectionError, type DetectorPlugin, type Detector, type Parser, type MaybePromise } from './registry.ts';
export { CachedFileAccess } from './cache.ts';
