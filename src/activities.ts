import { diagnostics, failure, type ContextTemplate, type ParseResult } from './types.ts';
import { decimal, xml, type Element } from './xml.ts';

const moveOnCriteria = new Map([
  ['Passed', 'PASSED'],
  ['Completed', 'COMPLETED'],
  ['NotApplicable', 'NOT_APPLICABLE'],
  ['CompletedAndPassed', 'COMPLETED_AND_PASSED'],
  ['CompletedOrPassed', 'COMPLETED_OR_PASSED'],
]);

function* assignableUnits(container: Element): Generator<Element> {
  for (const child of container.children) {
    if (child.name === 'au') yield child;
    if (child.name === 'block') yield* assignableUnits(child);
  }
}

function template(node: Element): ContextTemplate | null {
  const context = node.child('contextTemplate');
  if (!context) return null;
  function object(parent: Element): ContextTemplate {
    return Object.fromEntries(parent.children.map(item => [
      item.name, item.children.length ? object(item) : item.text.trim(),
    ]));
  }
  return object(context);
}

export function parseCmi5(source: string, manifestFile: string): ParseResult {
  const root = xml(source);
  const course = root?.child('course');
  if (!root || root.name !== 'courseStructure' || !course) return failure('PARSE');
  const title = course.child('title')?.value('langstring');
  if (!title) return failure('PARSE', [manifestFile, 'CMI5_MISSING_TITLE']);
  const units = Array.from(assignableUnits(root));
  const launchUrl = units[0]?.value('url');
  if (!launchUrl) return failure('PARSE', [manifestFile, 'CMI5_MISSING_LAUNCH_URL']);
  if (!course.attr.id?.trim()) return failure('PARSE');
  const scores = new Map<string, number>();
  const criteria = new Map<string, string>();
  const contexts = new Map<string, ContextTemplate>();
  for (const unit of units) {
    const { id, moveOn, masteryScore } = unit.attr;
    if (!id?.trim()) return failure('PARSE');
    const criterion = moveOnCriteria.get(moveOn);
    if (criterion) criteria.set(id, criterion);
    const score = decimal(masteryScore);
    if (score !== undefined && score >= 0 && score <= 1) scores.set(id, score);
    const context = template(unit);
    if (context) contexts.set(id, context);
  }
  return {
    moduleType: 'CMI5', edition: 'CMI5', manifestFile, title, launchUrl,
    identifier: course.attr.id,
    description: course.child('description')?.value('langstring') || null,
    version: null, durationSeconds: 0, xapiEnabled: true, multipleLaunchableUnits: false,
    ...diagnostics(manifestFile),
    details: {
      unitIds: units.map(unit => unit.attr.id),
      moveOn: Object.fromEntries(criteria),
      masteryScores: Object.fromEntries(scores),
      courseContextTemplate: template(course),
      unitContextTemplates: Object.fromEntries(contexts),
    },
  };
}

export function parseTinCan(source: string, manifestFile: string): ParseResult {
  const root = xml(source);
  const activities = root?.child('activities')?.all('activity');
  const first = activities?.[0];
  if (root?.name !== 'tincan' || !activities || !first) return failure('PARSE');
  const title = first.value('name');
  if (!title) return failure('PARSE', [manifestFile, 'XAPI_MISSING_TITLE']);
  const launches = first.all('launch');
  const extensions = new Map<string, string>();
  const ns = 'https://elearnkit.dev/ns/tincan';
  for (const group of first.all('extensions')) {
    if (group.namespace !== ns) continue;
    for (const entry of group.all('extension')) {
      const key = entry.attr.key?.trim();
      if (entry.namespace === ns && key) extensions.set(key, entry.text.trim());
    }
  }
  const launchUrl = first.value('launch');
  if (!launchUrl) return failure('PARSE', [manifestFile, 'XAPI_MISSING_LAUNCH_URL']);
  if (!first.attr.type?.trim() || activities.some(a => !a.attr.id?.trim())) return failure('PARSE');
  return {
    moduleType: 'XAPI', edition: 'XAPI', manifestFile, title, launchUrl,
    identifier: first.attr.id, description: first.value('description') || null,
    version: null, durationSeconds: 0, xapiEnabled: true, multipleLaunchableUnits: false,
    ...diagnostics(manifestFile),
    details: {
      activityIds: activities.map(a => a.attr.id),
      localizedNames: Object.fromEntries(first.all('name').map(name => [
        name.attr.lang?.trim() || 'und', name.text.trim(),
      ])),
      ...(extensions.size && { extensions: Object.fromEntries(extensions) }),
      ...(launches.length > 1 && {
        localizedLaunches: Object.fromEntries(launches.map(node => [
          node.attr.lang?.trim() || 'und', node.text.trim(),
        ])),
      }),
      activityType: first.attr.type,
    },
  };
}
