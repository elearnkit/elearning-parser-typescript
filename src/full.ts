import { parsePackage, type ParserOptions } from './summary.ts';
import { aicc } from './full-aicc.ts';
import { ManifestReader, type Fields } from './manifest.ts';
import type { ModuleMetadata } from './types.ts';
import { fatal, scormIssues, validation } from './validation.ts';
import { Decimal, encode, floating } from './wire.ts';
import { xml, type Element } from './xml.ts';

function enumName(value: string): string {
  return value
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[, ]/g, '_')
    .toUpperCase();
}

function walk(nodes: Fields[] | null, key: string): Fields[] {
  return (nodes ?? []).flatMap((node) => [node, ...walk(node[key], key)]);
}

function activities(reader: ManifestReader, root: Element, summary: ModuleMetadata): Fields {
  if (summary.moduleType === 'XAPI') {
    const ns = 'https://elearnkit.dev/ns/tincan';
    const activities = root
      .child('activities')!
      .all('activity')
      .map((node) => {
        const extensions = node
          .all('extensions')
          .filter((e) => e.namespace === ns)
          .flatMap((e) => e.all('extension'))
          .filter((e) => e.namespace === ns && e.attr.key);
        return {
          ...reader.read(node, 'activity'),
          extensions: Object.fromEntries(extensions.map((e) => [e.attr.key.trim(), e.text.trim()])),
        };
      });
    const first = activities[0];
    const localized = (key: string) =>
      Object.fromEntries((first[key] ?? []).map((v: Fields) => [v.lang || 'und', v.value]));
    return {
      manifest: { activities },
      activityType: first.type,
      launchActivityId: first.id,
      launchActivityUrl: summary.launchUrl,
      localizedNames: localized('names'),
      localizedDescriptions: localized('descriptions'),
      localizedLaunches: localized('launches'),
    };
  }
  if (summary.moduleType !== 'CMI5') throw new TypeError('Expected cmi5');
  const manifest = reader.read(root, 'cmi5');
  const blocks = walk(manifest.blocks, 'nestedBlocks');
  // The serialized course lists direct AUs first, followed by block AUs.
  const units: Fields[] = [manifest, ...blocks].flatMap((group) => group.assignableUnits ?? []);
  const values = (key: string, convert = (value: any) => value) =>
    Object.fromEntries(units.filter((u) => u[key] != null).map((u) => [u.id, convert(u[key])]));
  const details = summary.details;
  return {
    manifest,
    assignableUnitIds: units.map((u) => u.id),
    assignableUnitUrls: units.map((u) => u.url),
    auDetails: Object.fromEntries(
      units.map((u) => [
        u.id,
        {
          title: u.title?.strings?.[0]?.value ?? null,
          description: u.description?.strings?.[0]?.value ?? null,
          url: u.url,
        },
      ]),
    ),
    blockIds: (manifest.blocks ?? []).map((b: Fields) => b.id),
    objectiveIds: (manifest.objectives?.objectives ?? []).map((o: Fields) => o.id),
    activityTypes: values('activityType'),
    courseContextTemplate: manifest.course.contextTemplate,
    assignableUnitContextTemplates: values('contextTemplate'),
    entitlementKeys: values('entitlementKey'),
    launchMethods: values('launchMethod', enumName),
    launchParameters: values('launchParameters'),
    masteryScores: Object.fromEntries(
      Object.entries(details.masteryScores).map(([k, v]) => [k, floating(v)]),
    ),
    moveOnCriteria: details.moveOn,
  };
}

// Java exposes the iteration order of its string HashSet in the SCO array.
function scoIds(values: (string | null)[]): (string | null)[] {
  const unique = [...new Set(values)];
  let capacity = 16;
  while (unique.length * 4 > capacity * 3) capacity *= 2;
  function bucket(value: string | null) {
    if (value === null) return 0;
    let hash = 0;
    for (let i = 0; i < value.length; i++) hash = (Math.imul(hash, 31) + value.charCodeAt(i)) | 0;
    return (hash ^ (hash >>> 16)) & (capacity - 1);
  }
  return unique.sort((a, b) => bucket(a) - bucket(b));
}

function sequencing(manifest: Fields, items: Fields[], level: string, fourth = false): Fields {
  const indicators = new Set<string>();
  for (const key of ['imsss', 'adlseq', 'adlnav']) {
    if (manifest['xmlns:' + key]) indicators.add(key.toUpperCase() + '_NAMESPACE');
    if (manifest['xsi:schemaLocation']?.toLowerCase().includes(key))
      indicators.add('SCHEMA_LOCATION_' + key.toUpperCase());
  }
  const resources: Fields[] = manifest.resources.resourceList ?? [];
  manifest.scoids = scoIds(resources.filter((r) => r.scormtype === 'sco').map((r) => r.identifier));
  if (manifest.scoids.length) indicators.add('RESOURCE_SCO');
  const controlModes: Fields = Object.create(null);
  const deliveryControlOverrides: string[] = [];
  const activityDeliveryControls: Fields = Object.create(null);
  const completionThresholds: Fields = Object.create(null);
  const hideLmsUi: Fields = Object.create(null);
  const objectives = new Set<string>();
  const defaults = { tracked: true, completionSetByContent: false, objectiveSetByContent: false };
  const collection: Fields[] = manifest.sequencingCollection?.sequencingList ?? [];
  const sequences = [...collection];
  if (collection.length) {
    indicators.add('SEQUENCING_COLLECTION');
    indicators.add('COLLECTION_SEQUENCING_DEFINITION');
  }
  const definitions = new Map(collection.filter((s) => s.id).map((s) => [s.id, s]));
  for (const org of manifest.organizations.organizationList) {
    if (org.sequencing) {
      indicators.add('ORGANIZATION_SEQUENCING');
      indicators.add('ACTIVITY_SEQUENCING');
      sequences.push(org.sequencing);
    }
    // Only direct organization items contribute global mappings in Java.
    for (const item of org.items ?? []) {
      for (const key of ['objectives', 'adlObjectives']) {
        const group = item.sequencing?.[key];
        for (const obj of [group?.primaryObjective, ...(group?.objectiveList ?? [])]) {
          for (const mapping of obj?.mapInfo ?? obj?.mapInfoList ?? []) {
            if (mapping.targetObjectiveID) objectives.add(mapping.targetObjectiveID);
          }
        }
      }
    }
  }
  manifest.globalObjectiveIds = [...objectives];
  for (const item of items) {
    const key = item.identifier;
    if (item.items?.length) indicators.add('ITEM_HAS_CHILDREN');
    if (!item.identifierref) indicators.add('ITEM_NO_IDENTIFIER_REF');
    if (!item.visible) indicators.add('ITEM_IS_VISIBLE_FALSE');
    if (item.completionThreshold) {
      indicators.add('COMPLETION_THRESHOLD');
      if (key)
        completionThresholds[key] = Object.fromEntries(
          Object.entries(item.completionThreshold).filter(([k]) => !k.startsWith('authored')).map(([k, v]) => [
            k,
            typeof v === 'boolean' ? v : new Decimal(String(v)),
          ]),
        );
    }
    const hidden = item.presentation?.navigationInterface?.hideLMSUI;
    if (hidden?.length) {
      indicators.add('PRESENTATION_CONTROLS');
      if (key) hideLmsUi[key] = hidden.map(enumName);
    }
    const seq = item.sequencing;
    if (seq) {
      indicators.add('ACTIVITY_SEQUENCING');
      sequences.push(seq);
      if (key && seq.controlMode) controlModes[key] = seq.controlMode;
    }
    if (!key) continue;
    const declared = seq?.deliveryControls ?? definitions.get(seq?.idRef)?.deliveryControls;
    const delivery = declared ?? defaults;
    activityDeliveryControls[key] = delivery;
    if (fourth ? declared : Object.entries(defaults).some(([k, v]) => delivery[k] !== v))
      deliveryControlOverrides.push(key);
  }
  const flags = {
    controlMode: 'CONTROL_MODE',
    deliveryControls: 'DELIVERY_CONTROLS',
    rollupRules: 'ROLLUP_RULES',
    sequencingRules: 'RULES',
    objectives: 'OBJECTIVES',
    adlObjectives: 'ADL_OBJECTIVES',
    auxiliaryResources: "AUXILIARY_RESOURCES",
    id: 'ID',
    idRef: 'IDREF',
    constrainChoiceConsiderations: 'CONSTRAIN_CHOICE',
    rollupConsiderations: 'ROLLUP_CONSIDERATIONS',
  };
  for (const seq of sequences) {
    for (const [key, suffix] of Object.entries(flags))
      if (seq[key]) indicators.add('SEQUENCING_' + suffix);
    if (
      Object.entries(seq.limitConditions ?? {}).some(
        ([key, v]) => !key.startsWith('authored') && (v instanceof Decimal ? Number(v.text) : v),
      )
    )
      indicators.add('SEQUENCING_LIMIT_CONDITIONS');
    if (Object.values(seq.randomizationControls ?? {}).some((v) => v && v !== 'never'))
      indicators.add('SEQUENCING_RANDOMIZATION');
  }
  return {
    activityDeliveryControls,
    deliveryControlOverrides,
    controlModes,
    completionThresholds,
    hideLmsUi,
    dataFromLms: Object.fromEntries(
      items
        .filter((i) => i.identifier && i.dataFromLMS != null)
        .map((i) => [i.identifier, i.dataFromLMS]),
    ),
    timeLimitActions: Object.fromEntries(
      items
        .filter((i) => i.identifier && i.timeLimitAction)
        .map((i) => [i.identifier, enumName(i.timeLimitAction)]),
    ),
    hasSequencing: level === 'FULL',
    sequencingIndicators: [...indicators].sort(),
    sequencingLevel: level,
  };
}

function readManifest(reader: ManifestReader, root: Element, edition: string): Fields {
  const manifest: Fields = Object.fromEntries(
    Object.entries(root.attr).filter(([k]) => ['identifier', 'version'].includes(k)),
  );
  for (const key of ['organizations', 'resources'])
    manifest[key] = reader.read(root.child(key), key + edition);
  if (root.child('metadata')) manifest.metadata = reader.read(root.child('metadata'), 'metadata');
  if (edition === '12' && root.attr.base) manifest.base = root.attr.base;
  if (edition === '2004') {
    // Java binds ordinary prefix-named attributes here, ignoring xmlns declarations.
    for (const prefix of ['adlcp', 'adlnav', 'adlseq', 'imsss']) {
      if (prefix in root.attr) manifest['xmlns:' + prefix] = root.attr[prefix];
    }
    if ('schemaLocation' in root.attr) manifest['xsi:schemaLocation'] = root.attr.schemaLocation;
    const collection = root.child('sequencingCollection');
    if (collection) manifest.sequencingCollection = reader.read(collection, 'sequenceCollection');
  }
  const nested = root.all('manifest');
  if (nested.length) {
    manifest.subManifests = nested.map((node) => {
      const child = readManifest(reader, node, edition);
      // Nested manifests also serialize their derived SCO and objective IDs.
      if (edition === '2004' && child.organizations?.organizationList && child.resources)
        sequencing(child, [], 'NONE');
      return child;
    });
  }
  return manifest;
}

function scorm(reader: ManifestReader, root: Element, summary: ModuleMetadata): Fields {
  const edition = summary.moduleType === 'SCORM_12' ? '12' : '2004';
  const manifest = readManifest(reader, root, edition);
  const orgs: Fields[] = manifest.organizations.organizationList;
  const selected = orgs.find((o) => o.identifier === manifest.organizations.default) ?? orgs[0];
  const items = walk(selected.items, 'items');
  if (summary.moduleType !== 'SCORM_2004') {
    return {
      manifest,
      masteryScores: Object.fromEntries(
        items
          .filter((i) => i.identifier && i.masteryScore != null)
          .map((i) => [i.identifier, i.masteryScore]),
      ),
      prerequisites: Object.fromEntries(
        items
          .filter((i) => i.identifier && i.prerequisites?.value)
          .map((i) => [i.identifier, i.prerequisites.value]),
      ),
      customData: Object.fromEntries(
        items
          .filter((i) => i.identifier && i.dataFromLMS != null)
          .map((i) => [i.identifier, i.dataFromLMS]),
      ),
    };
  }
  return { manifest, ...sequencing(manifest, items, summary.details.sequencingLevel, reader.fourth) };
}

/** Serialize complete metadata and validation, preserving numeric scale and field order. */
export function parsePackageJson(files: ReadonlyMap<string, string>, base = '',
                                 options: ParserOptions = {}): string {
  return render(files, base, options, 'full');
}

/** Serialize metadata alone, retaining the complete response on fatal errors. */
export function parseOnlyJson(files: ReadonlyMap<string, string>, base = '',
                              options: ParserOptions = {}): string {
  return render(files, base, options, 'metadata');
}

/** Serialize validation alone, retaining the complete response on fatal errors. */
export function validatePackageJson(files: ReadonlyMap<string, string>, base = '',
                                    options: ParserOptions = {}): string {
  return render(files, base, options, 'validation');
}

export function render(files: ReadonlyMap<string, string>, base: string, options: ParserOptions,
                       mode: 'full' | 'metadata' | 'validation', size = -1): string {
  const summary = parsePackage(files, options, false);
  if ('error' in summary) return encode(fatal(summary, base));
  let fields: Fields;
  let issues: ReturnType<typeof scormIssues> = [];
  if (summary.moduleType === 'AICC') fields = aicc(files, summary);
  else {
    const root = xml(files.get(summary.manifestFile)!)!;
    const reader = new ManifestReader(files, summary.edition === 'SCORM_2004_4TH_EDITION');
    if (summary.moduleType.startsWith('SCORM')) {
      fields = scorm(reader, root, summary);
      if (mode !== 'metadata') issues = scormIssues(root, summary.moduleType === 'SCORM_12');
    } else fields = activities(reader, root, summary);
  }
  const metadata = {
    ...fields,
    moduleType: summary.moduleType,
    moduleEditionType: summary.edition,
    manifestFile: summary.manifestFile,
    xapiEnabled: summary.xapiEnabled,
    sizeOnDisk: summary.moduleType.startsWith('SCORM') ? size : -1,
  };
  if (mode === 'metadata') return encode(metadata);
  const result = validation(issues);
  if (mode === 'validation') return encode(result);
  return encode({ metadata, valid: result.valid, validation: result });
}
