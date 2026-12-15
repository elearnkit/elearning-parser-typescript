import {
  diagnostics, failure, type CompletionThreshold, type ParseResult,
  type Scorm2004Edition, type SequencingLevel,
} from './types.ts';
import { xml, type Element } from './xml.ts';

function seconds(value = ''): number {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value);
  if (!match) return 0;
  const [, days = '0', hours = '0', minutes = '0', secs = '0'] = match;
  return Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(secs);
}

function sequencing(root: Element, scoCount: number): SequencingLevel {
  let minimal = false;
  for (const rules of root.descendants('sequencing')) {
    for (const node of rules.children) {
      const a = node.attr;
      switch (node.name) {
        case 'limitConditions':
          if (Number(a.attemptLimit) > 0 || a.beginTimeLimit || a.endTimeLimit ||
              Object.values(a).some(value => seconds(value) > 0)) return 'FULL';
          break;
        case 'controlMode':
          if (a.choice === 'false' || a.choiceExit === 'false' || a.forwardOnly === 'true' ||
              a.useCurrentAttemptObjectiveInfo === 'false' ||
              a.useCurrentAttemptProgressInfo === 'false') return 'FULL';
          minimal = true;
          break;
        case 'deliveryControls':
          if (a.tracked === 'false' ||
              (a.completionSetByContent === 'true') !== (a.objectiveSetByContent === 'true')) {
            return 'FULL';
          }
          minimal = true;
          break;
        case 'randomizationControls':
          if (Number(a.selectCount) > 0 || a.reorderChildren === 'true' ||
              [a.selectionTiming, a.randomizationTiming].some(t => t && t !== 'never')) {
            return 'FULL';
          }
          break;
        default:
          return 'FULL';
      }
    }
  }
  if (scoCount > 1) return 'MULTI';
  return minimal ? 'MINIMAL' : 'NONE';
}

function threshold(node: Element): CompletionThreshold {
  const { completedByMeasure, minProgressMeasure, progressWeight } = node.attr;
  const text = node.text.trim();
  const flag = completedByMeasure?.trim();
  return {
    completedByMeasure: flag === undefined ? !!text : flag === 'true' || flag === '1',
    minProgressMeasure: Number(minProgressMeasure || text || 1),
    progressWeight: Number(progressWeight ?? 1),
  };
}

function edition2004(version: string): Scorm2004Edition {
  if (/4th/i.test(version)) return 'SCORM_2004_4TH_EDITION';
  if (/3rd/i.test(version)) return 'SCORM_2004_3RD_EDITION';
  return 'SCORM_2004_2ND_EDITION';
}

function isSco(resource: Element): boolean {
  return (resource.attr.scormType ?? resource.attr.scormtype)?.toLowerCase() === 'sco';
}

/** Resolve item references at the current level before descending into folders. */
function firstLaunch(org: Element, resources: Map<string, Element>): string | undefined {
  const items = org.all('item');
  for (const item of items) {
    const ref = item.attr.identifierref?.trim();
    const href = ref && resources.get(ref)?.attr.href;
    if (href?.trim()) return href;
  }
  for (const item of items) {
    const href = firstLaunch(item, resources);
    if (href) return href;
  }
}

function localized(node?: Element): string | undefined {
  return node?.children.find(c => c.name === 'string' || c.name === 'langstring')?.text.trim();
}

export function parseScorm(files: ReadonlyMap<string, string>): ParseResult {
  const manifestFile = 'imsmanifest.xml';
  const root = xml(files.get(manifestFile)!);
  const metadata = root?.child('metadata');
  const schema = metadata?.value('schemaversion') ?? '';
  const legacy = /^1\.2\b/.test(schema);
  // The v1p2 namespace identifies second edition. v1p3 alone cannot distinguish third and fourth.
  const secondEdition = !schema &&
    root?.declaredNamespaces.some(uri => uri === 'http://www.adlnet.org/xsd/adlcp_v1p2');
  if (!root || root.name !== 'manifest' ||
      (!legacy && !secondEdition && !/^(2004|(?:CAM\s+)?1\.3)\b/i.test(schema))) {
    return failure('DETECTION');
  }
  const prefix = legacy ? 'SCORM12' : 'SCORM2004';
  const errors: string[] = [];
  const warnings: string[] = [];
  const location = metadata?.value('location');
  let lom = metadata?.child('lom');
  if (location && files.has(location)) {
    lom = xml(files.get(location)!);
    if (!lom) return failure('PARSE');
  }
  const general = lom?.child('general');
  const organizations = root.child('organizations');
  const orgs = organizations?.all('organization') ?? [];
  const defaultId = organizations?.attr.default?.trim();
  const requested = orgs.find(org => org.attr.identifier?.trim() === defaultId);
  if (defaultId && !requested) errors.push(prefix + '_INVALID_DEFAULT_ORG');
  const org = requested ?? orgs[0];
  if (!legacy && defaultId && org && !org.attr.identifier?.trim()) return failure('PARSE');
  const title = org?.value('title') || localized(general?.child('title'));
  if (!title) return failure('PARSE', [manifestFile, prefix + '_MISSING_TITLE']);

  const resources = root.child('resources')?.all('resource') ?? [];
  const byId = new Map(resources.map(res => [res.attr.identifier?.trim(), res]));
  const launchUrl = org && firstLaunch(org, byId);
  if (!launchUrl) return failure('PARSE', [manifestFile, prefix + '_MISSING_LAUNCH_URL']);

  // Diagnostics span the entire manifest. The launch and SCO item count use one organization.
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const node of [root, ...orgs, ...resources]) {
    const id = node.attr.identifier?.trim();
    if (!id) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  for (const _ of duplicates) errors.push('DUPLICATE_IDENTIFIER');
  const referenced = new Set<string>();
  for (const organization of orgs) {
    for (const item of organization.descendants('item')) {
      const ref = item.attr.identifierref?.trim();
      if (!ref) continue;
      referenced.add(ref);
      if (!byId.has(ref)) errors.push(prefix + '_MISSING_RESOURCE_REF');
    }
  }
  for (const resource of resources) {
    if (!referenced.has(resource.attr.identifier?.trim())) warnings.push('ORPHANED_RESOURCE');
    if (isSco(resource) && !resource.attr.href?.trim()) errors.push(prefix + '_MISSING_LAUNCH_URL');
  }

  const scores = new Map<string, number>();
  const prerequisites = new Map<string, string>();
  const timeLimitActions = new Map<string, string>();
  const primaryObjectives = new Map<string, string>();
  const rollupActions = new Map<string, string[]>();
  const hiddenNavigation = new Map<string, string[]>();
  const thresholds = new Map<string, CompletionThreshold>();
  const scoCount = resources.filter(isSco).length;
  let scoItems = 0;
  for (const item of org.descendants('item')) {
    const { identifier, identifierref } = item.attr;
    const resource = identifierref && byId.get(identifierref.trim());
    if (resource && isSco(resource)) scoItems++;
    const score = item.value('masteryscore');
    if (score && Number.isFinite(Number(score))) scores.set(identifier, Number(score));
    const rule = item.value('prerequisites');
    if (rule) prerequisites.set(identifier, rule);
    if (legacy) {
      const action = item.value('timelimitaction') || item.value('timeLimitAction');
      if (action) timeLimitActions.set(identifier, action);
      continue;
    }
    const seq = item.child('sequencing');
    const primary = seq?.child('objectives')?.child('primaryObjective')?.attr.objectiveID;
    if (primary) primaryObjectives.set(identifier, primary);
    const actions = seq?.child('rollupRules')?.all('rollupRule')
      .map(rule => rule.child('rollupAction')?.attr.action).filter((a): a is string => !!a);
    if (actions?.length) rollupActions.set(identifier, actions);
    const hidden = item.child('presentation')?.child('navigationInterface')?.all('hideLMSUI')
      .map(node => node.text.trim()).filter(Boolean);
    if (hidden?.length) hiddenNavigation.set(identifier, hidden);
    const completion = item.child('completionThreshold');
    if (completion) thresholds.set(identifier, threshold(completion));
  }
  const common = {
    manifestFile, identifier: root.attr.identifier ?? '', title, launchUrl,
    description: localized(general?.child('description')) || null,
    version: root.attr.version ?? null,
    durationSeconds: seconds(lom?.child('technical')?.child('duration')?.value('duration')),
    xapiEnabled: files.has('xAPI.js') || files.has('sendStatement.js'),
    multipleLaunchableUnits: (legacy ? scoCount : scoItems) > 1,
    ...diagnostics(manifestFile, errors, warnings),
  };
  if (legacy) return {
    ...common, moduleType: 'SCORM_12', edition: 'SCORM_12',
    details: {
      ...(timeLimitActions.size && { timeLimitActions: Object.fromEntries(timeLimitActions) }),
      masteryScores: Object.fromEntries(scores),
      prerequisites: Object.fromEntries(prerequisites),
    },
  };
  return {
    ...common, moduleType: 'SCORM_2004', edition: edition2004(schema),
    details: {
      ...(primaryObjectives.size && { primaryObjectives: Object.fromEntries(primaryObjectives) }),
      ...(rollupActions.size && { rollupActions: Object.fromEntries(rollupActions) }),
      ...(hiddenNavigation.size && { hiddenNavigation: Object.fromEntries(hiddenNavigation) }),
      completionThresholds: Object.fromEntries(thresholds),
      sequencingLevel: sequencing(root, scoCount),
    },
  };
}
