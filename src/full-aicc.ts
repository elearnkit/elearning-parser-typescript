import { prerequisite, readCourse, readTable } from './aicc.ts';
import { duration, type Fields } from './manifest.ts';
import type { ModuleMetadata } from './types.ts';
import { floating } from './wire.ts';
import { decimal } from './xml.ts';

function pairs(raw = ''): Record<string, string> {
  return Object.fromEntries(
    raw
      .split(';')
      .filter((p) => p.includes('='))
      .map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]),
  );
}

function score(raw?: string) {
  const n = decimal(raw?.replace(/%+$/, ''));
  return n === undefined ? null : floating(n > 1 ? n / 100 : n);
}

function expression(member: string, raw: string) {
  const rule = prerequisite(member, raw);
  if (!rule) return null;
  const ids = new Set<string>();
  const operators = new Map([
    ['|', 'OR'],
    ['&', 'AND'],
    ['!', 'NOT'],
  ]);
  const tokens = (raw.match(/\*?[^\s()!&|*]+|[()!&|]/g) ?? []).map((token) => {
    const optional = token.startsWith('*');
    let value = token.replace(/^\*+/, '');
    value = operators.get(value) ?? value;
    let type = 'IDENTIFIER';
    if (['AND', 'OR', 'NOT'].includes(value.toUpperCase())) {
      value = value.toUpperCase();
      type = 'OPERATOR';
    } else if (value === '(' || value === ')') type = value === '(' ? 'LEFT_PAREN' : 'RIGHT_PAREN';
    else ids.add(value);
    return { value, optional, unary: value === 'NOT', type };
  });
  const stack: Fields[] = [];
  const postfixTokens = rule.postfix.map((value) => {
    const arity = value === 'NOT' ? 1 : ['AND', 'OR'].includes(value) ? 2 : 0;
    const children = arity ? stack.splice(-arity) : [];
    stack.push({ type: arity ? value : 'IDENTIFIER', value, children });
    return {
      value,
      type: arity ? 'OPERATOR' : 'IDENTIFIER',
      unary: arity === 1,
      optional: rule.optional.includes(value),
    };
  });
  return {
    ast: stack[0],
    mandatory: !rule.optional.length,
    optionalAuIds: rule.optional,
    postfixTokens,
    referencedAuIds: [...ids],
    rawExpression: raw,
    tokens,
  };
}

function project(row: Fields, names: string): Fields {
  return Object.fromEntries(names.split(' ').map((k) => [k, row[k.toLowerCase()] ?? null]));
}

export function aicc(files: ReadonlyMap<string, string>, summary: ModuleMetadata): Fields {
  const base = summary.manifestFile.slice(0, -4).toLowerCase();
  const lower = new Map([...files].map(([k, v]) => [k.toLowerCase(), v]));
  const source = files.get(summary.manifestFile)!;
  const { fields, description } = readCourse(source);
  const behavior = Object.fromEntries(readCourse(source, '[course_behavior]').fields);
  const course = {
    Course: project(
      Object.fromEntries(fields),
      'Course_Creator Course_ID Course_Title Course_System Level Max_Fields_CST Max_Fields_ORT Total_AUs Total_Blocks Total_Complex_Obj Total_Objectives Version',
    ),
    Course_Behavior: project(
      behavior,
      'Max_Normal Mastery_Score Max_Time_Allowed Time_Limit_Action',
    ),
    Course_Description: description
      ? description + '\n'.repeat(Math.max(0, (source.match(/\n+$/)?.[0].length ?? 0) - 1))
      : null,
  };
  function table(ext: string, first?: string) {
    const raw = lower.get(base + ext) ?? '';
    const rows = readTable(raw, true) ?? [];
    if (first && raw.replace(/\r\n/g, '\n').endsWith('\n\n')) rows.push({ [first]: '' });
    return rows;
  }
  const descriptors = table('.des', 'system_id').map((r) =>
    project(r, 'System_ID Developer_ID Title Description'),
  );
  const byId = new Map(descriptors.map((d) => [d.System_ID, d]));
  const pre = table('.pre');
  const ort = table('.ort');
  const graph: Record<string, string[]> = Object.create(null);
  for (const link of pre) {
    const src = link.source || link.pre_from;
    const dst = link.target || link.post_to;
    if (src && dst) (graph[src] ??= []).push(dst);
  }
  const objectives = new Map<string, Fields>();
  const associated: Record<string, string[]> = Object.create(null);
  for (const row of ort) {
    const id = row.objective_id;
    if (!id) continue;
    const satisfied = row.satisfied_by_measure?.toLowerCase();
    const weight = decimal(row.progress_measure_weight);
    if (!objectives.has(id))
      objectives.set(id, {
        id,
        description: row.objective_description ?? null,
        associatedAuIds: [],
        minNormalizedMeasure: score(row.min_normalized_measure),
        progressMeasureWeight: weight === undefined ? null : floating(weight),
        satisfiedByMeasure: satisfied ? ['true', '1', 'yes'].includes(satisfied) : null,
        statusMap: pairs(row.status_map),
      });
    if (row.au_system_id) {
      objectives.get(id)!.associatedAuIds.push(row.au_system_id);
      (associated[row.au_system_id] ??= []).push(id);
    }
  }
  const objectiveMetadata = [...objectives.values()];
  const advanced = objectiveMetadata.some(
    (o) => o.satisfiedByMeasure || o.progressMeasureWeight != null,
  );
  const attrs = new Map<string, Record<string, string>>();
  const children: Record<string, string[]> = Object.create(null);
  const rules = new Map<string, string>();
  const original = readTable(lower.get(base + '.cst')!, true, true) ?? [];
  const courseStructures = table('.cst', 'block').map((row, index) => {
    const { member, block } = row;
    if (member && row.attributes) {
      const attr = pairs(row.attributes);
      attrs.set(member, attr);
      if (attr.UR) (children[member] ??= []).push(attr.UR);
    }
    if (member && block && block.toUpperCase() !== 'ROOT') (children[block] ??= []).push(member);
    if (member && row.prerequisites) rules.set(member, row.prerequisites);
    return {
      block: block ?? null,
      member: member ?? null,
      prerequisites: row.prerequisites || null,
      attributesRaw: row.attributes || null,
      additionalColumns: Object.fromEntries(
        Object.entries(original[index] ?? {}).filter(
          ([key, value]) =>
            value &&
            !['block', 'member', 'prerequisites', 'attributes'].includes(key.toLowerCase()),
        ),
      ),
    };
  });
  const parsedPrerequisites: Fields[] = [];
  const units: Fields[] = table('.au', 'system_id').map((row) => {
    const unit = project(
      row,
      'AU_Password Command_Line Core_Vendor File_Name Mastery_Score Max_Score Max_Time_Allowed System_ID System_Vendor Time_Limit_Action Type web_launch',
    );
    const id = unit.System_ID;
    const attr = attrs.get(id) ?? {};
    unit.Max_Time_Allowed = attr.MT ?? unit.Max_Time_Allowed;
    unit.Time_Limit_Action = attr.TL ?? unit.Time_Limit_Action;
    const yes = (s: string) => ['true', 'yes', 'y', '1'].includes(s.toLowerCase());
    const override =
      'MANDATORY' in attr ? yes(attr.MANDATORY) : 'OPTIONAL' in attr ? !yes(attr.OPTIONAL) : null;
    const criteria = ['CA', 'CL', 'CR'].some((k) => k in attr)
      ? {
          completionAction: attr.CA ?? null,
          completionLessonStatus: attr.CL ?? null,
          completionResultStatus: attr.CR ?? null,
          additionalRules: Object.fromEntries(
            Object.entries(attr).filter(
              ([k]) => !['CA', 'CL', 'CR', 'MT', 'TL', 'MANDATORY', 'OPTIONAL'].includes(k),
            ),
          ),
        }
      : null;
    const raw = rules.get(id) ?? null;
    const model = raw ? expression(id, raw) : null;
    if (!unit.Mastery_Score && behavior.mastery_score) unit.Mastery_Score = behavior.mastery_score;
    if (model)
      parsedPrerequisites.push({
        assignableUnitId: id,
        expression: model,
        completionCriteria: criteria,
        rawExpression: raw,
        mandatory: model.mandatory,
        optionalAuIds: model.optionalAuIds,
        referencedAuIds: model.referencedAuIds,
        tokens: model.tokens.map((t) => t.value),
        postfixTokens: model.postfixTokens.map((t) => t.value),
      });
    return {
      ...unit,
      Descriptor: id ? (byId.get(id) ?? null) : null,
      Prerequisites: raw,
      completionCriteria: criteria,
      masteryScoreNormalized: score(unit.Mastery_Score),
      maxTimeAllowedNormalized: unit.Max_Time_Allowed ? duration(unit.Max_Time_Allowed) : null,
      timeLimitActionNormalized: unit.Time_Limit_Action ? unit.Time_Limit_Action.split(',') : [],
      prerequisiteModel: model,
      prerequisitesMandatoryOverride: override,
      prerequisiteOptionalAuIds: model?.optionalAuIds ?? [],
      prerequisiteReferencedAuIds: model?.referencedAuIds ?? [],
      prerequisitesMandatory: model?.mandatory ?? false,
    };
  });
  let launchUrl = summary.launchUrl;
  const root =
    courseStructures.find((row) => row.block?.toUpperCase() === 'ROOT') ?? courseStructures[0];
  const parameters = units.find((u) => u.System_ID === root?.member)?.web_launch;
  if (parameters) launchUrl += (launchUrl.includes('?') ? '&' : '?') + parameters;
  const manifest = {
    course,
    assignableUnits: units,
    descriptors,
    courseStructures,
    prerequisitesTable: pre,
    objectivesRelationTable: ort,
    launchUrl,
  };
  const level = decimal(fields.get('level')) ?? 1;
  const extended = units.some(
    (u) =>
      u.masteryScoreNormalized != null ||
      u.maxTimeAllowedNormalized != null ||
      u.timeLimitActionNormalized.length,
  );
  return {
    manifest,
    assignableUnitChildren: children,
    assignableUnitIds: units.map((u) => u.System_ID),
    assignableUnitNames: units.map((u) => u.File_Name),
    objectiveIds: [...objectives.keys()],
    objectiveMetadata,
    objectivesByAu: associated,
    objectivesRelationCount: ort.length || null,
    parsedPrerequisites,
    prerequisitesEdgeCount: pre.length || null,
    prerequisitesGraph: graph,
    requiresLevel2: !!(pre.length || parsedPrerequisites.length || extended || level >= 2),
    requiresLevel3: !!ort.length || level >= 3,
    requiresLevel4: advanced || level >= 4,
  };
}
