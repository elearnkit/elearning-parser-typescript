import { completionScore, limitTime, measure, validThreshold } from './measures.ts';
import {
  diagnostics, failure, type CompletionThreshold, type ParseResult,
  type Scorm2004Edition, type SequencingLevel,
} from './types.ts';
import { decimal, externalXml, xml, type Element } from './xml.ts';

const timeouts = new Set(['exit,message', 'exit,no message', 'continue,message', 'continue,no message']);
const rollups = new Set(['satisfied', 'notSatisfied', 'completed', 'incomplete']);
const navigation = new Set(['continue', 'previous', 'exit', 'exitAll', 'abandon', 'abandonAll', 'suspendAll']);

function flag(value?: string, fallback = false): boolean {
  if (value === undefined) return fallback;
  const text = value.trim();
  return text === 'true' || text === '1';
}

function seconds(value = ''): number {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value);
  if (!match) return 0;
  const [, days = '0', hours = '0', minutes = '0', secs = '0'] = match;
  const total = Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(secs);
  return Number.isFinite(total) ? total : 0;
}

function sequencing(root: Element, scoCount: number): SequencingLevel {
  let minimal = false;
  for (const rules of root.descendants('sequencing')) {
    for (const node of rules.children) {
      const a = node.attr;
      switch (node.name) {
        case 'limitConditions':
          if (Number(a.attemptLimit) > 0 || a.beginTimeLimit || a.endTimeLimit ||
              Object.values(a).some(value => seconds(limitTime(value)) > 0)) return 'FULL';
          break;
        case 'controlMode':
          if (!flag(a.choice, true) || !flag(a.choiceExit, true) || flag(a.forwardOnly) ||
              !flag(a.useCurrentAttemptObjectiveInfo, true) ||
              !flag(a.useCurrentAttemptProgressInfo, true)) return 'FULL';
          minimal = true;
          break;
        case 'deliveryControls':
          if (!flag(a.tracked, true) ||
              flag(a.completionSetByContent) !== flag(a.objectiveSetByContent)) {
            return 'FULL';
          }
          minimal = true;
          break;
        case 'randomizationControls':
          if (Number(a.selectCount) > 0 || flag(a.reorderChildren) ||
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

function threshold(node: Element, fourth: boolean): CompletionThreshold {
  const { completedByMeasure, minProgressMeasure, progressWeight } = node.attr;
  const text = node.text.trim();
  const simple = !!text && completedByMeasure === undefined &&
    minProgressMeasure === undefined && progressWeight === undefined;
  return {
    completedByMeasure: flag(completedByMeasure, simple),
    minProgressMeasure: Number(measure(minProgressMeasure ?? ((simple || !fourth) && text || '1'))),
    progressWeight: decimal(progressWeight) ?? 1,
  };
}

function edition2004(version: string): Scorm2004Edition {
  if (version.startsWith('1.2')) return 'SCORM_2004';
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
    const ref = item.attr.identifierref;
    const href = ref && resources.get(ref)?.attr.href;
    if (href?.trim()) return href.trim();
  }
  for (const item of items) {
    const href = firstLaunch(item, resources);
    if (href) return href;
  }
}

/** Resolve course-relative LOM paths without a filesystem or network lookup. */
export function lomPath(location?: string, directories?: ReadonlySet<string>): string | undefined {
  if (!location || location.startsWith('/') || !/\.xml$/i.test(location)) return;
  const parts: string[] = [];
  for (const part of location.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length || (directories && !directories.has(parts.join('/')))) return;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

// Mirror readManifest and the organization, item, resource and file bindings.
// Extensions can contain arbitrary metadata elements that are not course references.
function* componentMetadata(node: Element): Generator<Element> {
  const meta = node.children.filter(child => child.name.toLowerCase() === 'metadata').at(-1);
  if (meta) yield meta;
  const kind = node.name.toLowerCase();
  const nested = kind === 'resource' ? 'file' : kind === 'file' ? undefined : 'item';
  if (nested) {
    for (const child of node.children) {
      if (child.name.toLowerCase() === nested) yield* componentMetadata(child);
    }
  }
}

function* boundMetadata(root: Element): Generator<Element> {
  if (root.name !== 'manifest') return;
  const meta = root.child('metadata');
  if (meta) yield meta;
  for (const name of ['organization', 'resource']) {
    for (const child of root.child(name + 's')?.children ?? []) {
      if (child.name.toLowerCase() === name) yield* componentMetadata(child);
    }
  }
  for (const nested of root.all('manifest')) yield* boundMetadata(nested);
}

/** Select the same external metadata for package loading and score validation. */
export function* metadataPaths(root: Element): Generator<string> {
  for (const meta of boundMetadata(root)) {
    // The full binding uses the last child or the attribute without trimming.
    const children = meta.children.filter(c => c.name.toLowerCase() === 'location');
    const exact = children.at(-1)?.text ??
      Object.entries(meta.attr).filter(([key]) => key.toLowerCase() === 'location').at(-1)?.[1];
    if (exact && lomPath(exact)) yield exact;
  }
}

// The reader binds names case-insensitively and keeps the last occurrence.
// Java parses every score first, including attributes and repeated elements.
function validScores(root: Element): boolean {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.name.toLowerCase() !== 'scormenginepackageproperties') {
      for (const child of node.children) stack.push(child);
      continue;
    }
    for (const behavior of node.children) {
      if (behavior.name.toLowerCase() !== 'behavior') continue;
      const values = [...Object.entries(behavior.attr),
        ...behavior.children.map(child => [child.name, child.text])];
      for (const [name, value] of values) {
        if (name.toLowerCase() === 'thresholdscoreforcompletion' && value.trim() &&
            completionScore(value) === undefined) return false;
      }
    }
  }
  return true;
}

function validPackageScores(root: Element, files: ReadonlyMap<string, string>,
                            coursePath?: string, courseLom?: Element): boolean {
  if (!validScores(root)) return false;
  const checked = new Set<string>();
  if (coursePath && courseLom && files.has(coursePath)) {
    checked.add(coursePath);
    if (!validScores(courseLom)) return false;
  }
  for (const path of metadataPaths(root)) {
    if (checked.has(path)) continue;
    checked.add(path);
    const source = files.get(path);
    if (source === undefined) continue;
    const external = externalXml(source);
    if (external && !validScores(external)) return false;
  }
  return true;
}

function localized(node?: Element): string | undefined {
  return node?.children.find(c => c.name === 'string' || c.name === 'langstring')?.text.trim();
}

export function scormHeader(source: string) {
  const root = xml(source);
  const metadata = root?.child('metadata');
  // Some authoring tools put ADL version metadata on the organization.
  // Use it only for detection. Course-level LOM still comes from the manifest.
  const nested = root?.child('organizations')?.all('organization')
    .map(org => org.child('metadata'))
    .find(meta => meta?.value('schema').toUpperCase() === 'ADL SCORM' &&
      /^(1\.2|2004|(?:CAM\s+)?1\.3)\b/i.test(meta.value('schemaversion')));
  const versions = metadata?.children.filter(n => n.name.toLowerCase() === 'schemaversion');
  const namespace2004 = root?.declaredNamespaces.some(uri => /adlcp_v1p[23]$/.test(uri));
  const schema = metadata?.value('schemaversion') || nested?.value('schemaversion') ||
    (versions?.length ? (namespace2004 ? '2004' : '1.2') : '');
  const legacy = /^1\.2\b/.test(schema);
  // The v1p2 namespace identifies second edition. v1p3 alone cannot distinguish third and fourth.
  const secondEdition = !schema &&
    root?.declaredNamespaces.some(uri => uri === 'http://www.adlnet.org/xsd/adlcp_v1p2');
  if (!root || root.name !== 'manifest' ||
      (!legacy && !secondEdition && !/^(2004|(?:CAM\s+)?1\.3)\b/i.test(schema))) {
    return undefined;
  }
  return { root, metadata, legacy, versions, schema };
}

export function parseScorm(files: ReadonlyMap<string, string>, validate = true): ParseResult {
  const manifestFile = 'imsmanifest.xml';
  const header = scormHeader(files.get(manifestFile)!);
  if (!header) return failure('DETECTION');
  const { root, metadata, legacy, versions, schema } = header;
  if (!legacy && [...root.descendants('completionThreshold')].some(n => !validThreshold(n))) {
    return failure('PARSE');
  }
  if (!root.attr.identifier?.trim()) return failure('PARSE');
  // SCORM 1.2 matches authored IDs exactly. Only 2004 collapses edge whitespace.
  if (!legacy) {
    for (const tag of ['organizations', 'organization', 'item', 'resource']) {
      for (const node of root.descendants(tag)) {
        for (const key of ['identifier', 'identifierref', 'default']) {
          if (Object.hasOwn(node.attr, key)) node.attr[key] = node.attr[key].trim();
        }
      }
    }
  }
  const prefix = legacy ? 'SCORM12' : 'SCORM2004';
  const errors: string[] = [];
  const warnings: string[] = [];
  const location = lomPath(metadata?.child('location')?.text);
  let lom = metadata?.child('lom');
  if (location && files.has(location)) {
    lom = externalXml(files.get(location)!);
    if (!lom) return failure('PARSE');
  }
  if (!validPackageScores(root, files, location, lom)) return failure('PARSE');
  const courseDuration = lom?.child('technical')?.child('duration')?.value('duration');
  if (courseDuration?.startsWith('-') && (courseDuration.includes(':') || /^-P/i.test(courseDuration))) return failure('PARSE');
  const general = lom?.child('general');
  const organizations = root.child('organizations');
  const orgs = organizations?.all('organization') ?? [];
  const defaultId = organizations?.attr.default;
  const requested = orgs.find(org => org.attr.identifier === defaultId);
  if (validate && defaultId && !requested) errors.push(prefix + '_INVALID_DEFAULT_ORG');
  const org = requested ?? orgs[0];
  if (!legacy && defaultId && org && !org.attr.identifier?.trim()) return failure('PARSE');
  const title = org?.value('title') || localized(general?.child('title'));
  if (!title) return failure('PARSE', [manifestFile, prefix + '_MISSING_TITLE']);

  const resources = root.child('resources')?.all('resource') ?? [];
  for (const resource of resources) {
    const kind = resource.attr.scormtype ?? resource.attr.scormType;
    if (kind && kind !== 'asset' && kind !== 'sco') return failure('PARSE');
  }
  const byId = new Map(resources.map(res => [res.attr.identifier, res]));
  const launchUrl = org && firstLaunch(org, byId);
  if (!launchUrl) return failure('PARSE', [manifestFile, prefix + '_MISSING_LAUNCH_URL']);

  if (validate) {
    // Diagnostics span the entire manifest. The launch and SCO item count use one organization.
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    function recordId(node: Element): void {
      const id = node.attr.identifier;
      if (!id) return;
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
    }
    for (const node of [root, ...orgs, ...resources]) recordId(node);
    const referenced = new Set<string>();
    for (const organization of orgs) {
      for (const item of organization.descendants('item')) {
        const ref = item.attr.identifierref;
        if (!ref) continue;
        referenced.add(ref);
        if (!byId.has(ref)) errors.push(prefix + '_MISSING_RESOURCE_REF');
      }
    }
    for (const _ of duplicates) errors.push('DUPLICATE_IDENTIFIER');
    for (const resource of resources) {
      if (!referenced.has(resource.attr.identifier)) warnings.push('ORPHANED_RESOURCE');
      if (isSco(resource) && !resource.attr.href?.trim()) errors.push(prefix + '_MISSING_LAUNCH_URL');
    }
  }

  const scores = new Map<string, number>();
  const prerequisites = new Map<string, string>();
  const timeLimitActions = new Map<string, string>();
  const primaryObjectives = new Map<string, string>();
  const rollupActions = new Map<string, string[]>();
  const hiddenNavigation = new Map<string, string[]>();
  const edition = edition2004(versions?.at(-1)?.text.trim() || schema);
  const thresholds = new Map<string, CompletionThreshold>();
  const scoCount = resources.filter(isSco).length;
  let scoItems = 0;
  for (const item of org.descendants('item')) {
    const ref = item.attr.identifierref;
    const resource = ref && byId.get(ref);
    if (resource && isSco(resource)) scoItems++;
    const identifier = item.attr.identifier;
    if (!identifier) continue;
    if (legacy) {
      const limit = item.value('maxtimeallowed');
      if (seconds(limit) >= 2 ** 63 || (limit.includes(':') && limit.split(':').some(v => decimal(v) === undefined))) {
        return failure('PARSE');
      }
      const score = decimal(item.value('masteryscore'));
      if (score !== undefined && score >= 0 && score <= 100) scores.set(identifier, score);
      const rule = item.value('prerequisites');
      if (rule) prerequisites.set(identifier, rule);
      const action = item.value('timelimitaction') || item.value('timeLimitAction');
      if (timeouts.has(action)) timeLimitActions.set(identifier, action);
      continue;
    }
    const seq = item.child('sequencing');
    const primary = seq?.child('objectives')?.child('primaryObjective')?.attr.objectiveID;
    if (primary?.trim()) primaryObjectives.set(identifier, primary);
    const actions = seq?.child('rollupRules')?.all('rollupRule')
      .flatMap(rule => rule.all('rollupAction')).map(node => node.attr.action)
      .filter(action => rollups.has(action));
    if (actions?.length) rollupActions.set(identifier, actions);
    const hidden = item.child('presentation')?.child('navigationInterface')?.all('hideLMSUI')
      .map(node => node.text.trim()).filter(value => navigation.has(value));
    if (hidden?.length) hiddenNavigation.set(identifier, hidden);
    const completion = item.all('completionThreshold').at(-1);
    if (completion) thresholds.set(identifier, threshold(completion, edition === 'SCORM_2004_4TH_EDITION'));
  }
  const common = {
    manifestFile, identifier: root.attr.identifier, title, launchUrl,
    description: localized(general?.child('description')) || null,
    version: root.attr.version ?? null,
    durationSeconds: seconds(courseDuration),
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
    ...common, moduleType: 'SCORM_2004', edition,
    details: {
      ...(primaryObjectives.size && { primaryObjectives: Object.fromEntries(primaryObjectives) }),
      ...(rollupActions.size && { rollupActions: Object.fromEntries(rollupActions) }),
      ...(hiddenNavigation.size && { hiddenNavigation: Object.fromEntries(hiddenNavigation) }),
      completionThresholds: Object.fromEntries(thresholds),
      sequencingLevel: sequencing(root, scoCount),
    },
  };
}
