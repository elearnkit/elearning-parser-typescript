// Keep the protocol 2 wire shape while the library exposes the latest draft.
export function project(result, protocol) {
  if (protocol === 3) return result;
  if (protocol !== 2) throw new Error('Unsupported parser protocol');
  const { diagnostics, ...legacy } = result;
  if (legacy.details) {
    const { timeLimitActions, primaryObjectives, rollupActions, hiddenNavigation,
      extensions, localizedLaunches, ...details } = legacy.details;
    legacy.details = details;
  }
  return legacy;
}
