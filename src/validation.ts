import type { ParseFailure } from './types.ts';
import type { Element } from './xml.ts';

function issue(
  code: string,
  location: string,
  message: string,
  suggestedFix: string | null = null,
) {
  return {
    code,
    location,
    message,
    suggestedFix,
    severity: code === 'ORPHANED_RESOURCE' ? 'WARNING' : 'ERROR',
  };
}

export function validation(allIssues: ReturnType<typeof issue>[]) {
  const errors = allIssues.filter((i) => i.severity === 'ERROR');
  return {
    allIssues,
    errors,
    valid: !errors.length,
    warnings: allIssues.filter((i) => i.severity === 'WARNING'),
  };
}

export function fatal(result: ParseFailure, base: string) {
  const error = result.error;
  if (!result.diagnostics.length) return { error, validation: null };
  const { code, location } = result.diagnostics[0];
  const title = code.endsWith('_TITLE');
  let message: string;
  if (code.startsWith('SCORM12_')) {
    message =
      "SCORM 1.2 manifest at '" +
      base +
      "' is missing required " +
      (title ? '<title> element' : 'launch URL in <resource> element');
  } else if (code.startsWith('SCORM2004_')) {
    message =
      'SCORM 2004 manifest is missing a required ' +
      (title ? '<title> element' : '<launchUrl> in <resource> element');
  } else if (code.startsWith('AICC_')) {
    message =
      'AICC module has empty or missing ' +
      (title ? 'title' : 'launch URL') +
      ' in course file (expected in [Course_Data] section)';
  } else {
    message =
      (code.startsWith('CMI5_') ? 'cmi5' : 'TinCan') +
      ' module missing required ' +
      (title ? 'title' : 'launch URL') +
      ' field';
  }
  return {
    error,
    validation: validation([
      issue(code, code.startsWith('AICC_') ? '.crs file' : location, message),
    ]),
  };
}

// Detailed diagnostics retain traversal order, repeated occurrences and the precise source path.
export function scormIssues(root: Element, legacy: boolean): ReturnType<typeof issue>[] {
  const prefix = legacy ? 'SCORM12_' : 'SCORM2004_';
  const orgs = root.child('organizations')?.all('organization') ?? [];
  const resources = root.child('resources')?.all('resource') ?? [];
  const id = (value: string) => (legacy ? value : value?.trim());
  const references = new Set(orgs.flatMap(org => [...org.descendants('item')].map(i => id(i.attr.identifierref))));
  const identifiers = new Set(resources.map((r) => id(r.attr.identifier)));
  const issues = [];
  const paths = new Map<string, string[]>();
  function record(node: Element, path: string) {
    const key = node === root ? node.attr.identifier : id(node.attr.identifier);
    if (!key) return;
    if (!paths.has(key)) paths.set(key, []);
    paths.get(key)!.push(path);
  }
  const path = (node: Element) => node.name + "[@identifier='" + id(node.attr.identifier) + "']";
  record(root, 'manifest/@identifier');
  for (const org of orgs) record(org, 'organizations/' + path(org));
  for (const r of resources) record(r, 'resources/' + path(r));
  for (const [key, locations] of paths) {
    if (locations.length > 1)
      issues.push(
        issue(
          'DUPLICATE_IDENTIFIER',
          locations.join(', '),
          "Identifier '" + key + "' is used " + locations.length + ' times but must be unique',
          'Rename duplicate identifiers to be unique. Locations: ' + locations.join(', '),
        ),
      );
  }
  for (const r of resources) {
    const key = id(r.attr.identifier);
    if (key && !references.has(key))
      issues.push(
        issue(
          'ORPHANED_RESOURCE',
          'resources/' + path(r),
          "Resource '" + key + "' is not referenced by any item",
          'Either reference this resource from an item or remove it to reduce package size',
        ),
      );
  }
  const orgId = root.child('organizations')?.attr.default;
  if (orgId && !orgs.some((o) => id(o.attr.identifier) === id(orgId))) {
    issues.push(
      issue(
        prefix + 'INVALID_DEFAULT_ORG',
        'organizations/@default',
        "Default organization '" + id(orgId) + "' not found",
        'Ensure the default attribute references a valid organization identifier' +
          (legacy ? '' : ". Found: '" + id(orgId) + "'"),
      ),
    );
  }
  for (const org of orgs) {
    for (const item of org.descendants('item')) {
      const ref = id(item.attr.identifierref);
      if (ref && !identifiers.has(ref))
        issues.push(
          issue(
            prefix + 'MISSING_RESOURCE_REF',
            path(org) + '/' + path(item) + '/@identifierref',
            "Item references non-existent resource '" + ref + "'",
            'Ensure the identifierref attribute references a valid resource identifier' +
              (legacy ? '' : ". Referenced: '" + ref + "'"),
          ),
        );
    }
  }
  for (const r of resources) {
    if ((r.attr.scormtype ?? r.attr.scormType) === 'sco' && !r.attr.href?.trim()) {
      issues.push(
        issue(
          prefix + 'MISSING_LAUNCH_URL',
          path(r) + '/@href',
          "Resource '" + id(r.attr.identifier) + "' is missing href attribute (launch URL)",
          "Add an href attribute pointing to the SCO's launch file",
        ),
      );
    }
  }
  if (legacy) {
    for (const org of orgs) {
      if (![...org.descendants('item')].some((item) => item.attr.identifierref?.trim())) {
        issues.push(
          issue(
            'SCORM12_NO_LAUNCHABLE_RESOURCE',
            path(org),
            "Organization '" + org.attr.identifier + "' has no launchable resources",
            'Add at least one item with an identifierref attribute to reference a launchable resource',
          ),
        );
      }
    }
  }
  return issues;
}
