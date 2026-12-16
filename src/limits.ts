export function manifestLimit(limit?: number): number | undefined {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new RangeError('maxManifestSize must be a nonnegative byte count');
  }
  return limit;
}
