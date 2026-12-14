import { failure, type ContextTemplate, type ParseResult } from './types.js';
import { xml, type Element } from './xml.js';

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
  if (!title) return failure('PARSE', 'CMI5_MISSING_TITLE');
  const units = Array.from(root.descendants('au'));
  const launchUrl = units[0]?.value('url');
  if (!launchUrl) return failure('PARSE', 'CMI5_MISSING_LAUNCH_URL');
  const scores = new Map<string, number>();
  const criteria = new Map<string, string>();
  const contexts = new Map<string, ContextTemplate>();
  for (const unit of units) {
    const { id, moveOn, masteryScore } = unit.attr;
    if (moveOn) criteria.set(id, moveOn.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase());
    if (masteryScore?.trim() && Number.isFinite(Number(masteryScore))) {
      scores.set(id, Number(masteryScore));
    }
    const context = template(unit);
    if (context) contexts.set(id, context);
  }
  return {
    moduleType: 'CMI5', edition: 'CMI5', manifestFile, title, launchUrl,
    identifier: course.attr.id ?? '',
    description: course.child('description')?.value('langstring') || null,
    version: null, durationSeconds: 0, xapiEnabled: true, multipleLaunchableUnits: false,
    errors: [], warnings: [],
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
  if (!title) return failure('PARSE', 'XAPI_MISSING_TITLE');
  const launchUrl = first.value('launch');
  if (!launchUrl) return failure('PARSE', 'XAPI_MISSING_LAUNCH_URL');
  return {
    moduleType: 'XAPI', edition: 'XAPI', manifestFile, title, launchUrl,
    identifier: first.attr.id ?? '', description: first.value('description') || null,
    version: null, durationSeconds: 0, xapiEnabled: true, multipleLaunchableUnits: false,
    errors: [], warnings: [],
    details: {
      activityIds: activities.map(a => a.attr.id),
      localizedNames: Object.fromEntries(first.all('name').map(name => [
        name.attr.lang?.trim() || 'und', name.text.trim(),
      ])),
      activityType: first.attr.type ?? '',
    },
  };
}
