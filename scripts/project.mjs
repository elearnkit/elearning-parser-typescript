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

// The public summary uses JavaScript numbers. For exact protocol 3 decimal output,
// read the lossless weight strings from the same parser's serialized manifest.
export async function summaryJson(result, protocol, readFull) {
  const summary = project(result, protocol);
  const thresholds = summary.details?.completionThresholds;
  if (!thresholds || !Object.keys(thresholds).length) return JSON.stringify(summary);
  const { Decimal, encode } = await import('../dist/wire.js');
  const { organizations } = JSON.parse(await readFull()).metadata.manifest;
  const org = organizations.organizationList.find(o => o.identifier === organizations.default)
    ?? organizations.organizationList[0];
  function visit(items) {
    for (const item of items ?? []) {
      if (item.identifier && item.completionThreshold && Object.hasOwn(thresholds, item.identifier)) {
        thresholds[item.identifier].progressWeight = new Decimal(item.completionThreshold.progressWeight);
      }
      visit(item.items);
    }
  }
  visit(org.items);
  return encode(summary);
}
