import { diagnostics, failure, type AiccPrerequisite, type ParseResult } from './types.ts';

export function readCourse(text: string, sectionName = '[course]') {
  const fields = new Map<string, string>();
  const description: string[] = [];
  let section = '';
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.toLowerCase();
      continue;
    }
    if (section === '[course_description]') description.push(raw);
    const equals = line.indexOf('=');
    if (section === sectionName && equals > 0) {
      fields.set(line.slice(0, equals).trim().toLowerCase(), line.slice(equals + 1).trim());
    }
  }
  return { fields, description: description.join('\n').trim() };
}

// Records can span lines. A doubled quote inside a quoted field is literal.
export function readTable(text: string, preserveLineBreaks = false, preserveHeader = false): Record<string, string>[] | undefined {
  if (!preserveLineBreaks) text = text.replace(/\r\n?/g, "\n");
  const rows: Record<string, string>[] = [];
  let columns: string[] | undefined;
  let record: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '') + '\n';

  for (let i = 0; i < source.length; i++) {
    let ch = source[i];
    if (!quoted && ch === '\r') {
      if (source[i + 1] === '\n') i++;
      ch = '\n';
    }
    if (ch === '"') {
      if (quoted && source[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        if (quoted && !/[,\r\n]/.test(source[i + 1])) return undefined;
        quoted = !quoted;
      }
    } else if (!quoted && (ch === ',' || ch === '\n')) {
      record.push(field.trim());
      field = '';
      if (ch === '\n') {
        if (record.some(Boolean)) {
          if (!columns) {
            columns = preserveHeader ? record : record.map(name => name.toLowerCase());
          } else {
            rows.push(Object.fromEntries(columns.map((name, n) => [name, record[n] ?? ''])));
          }
        }
        record = [];
      }
    } else {
      field += ch;
    }
  }
  return quoted || !columns ? undefined : rows;
}

const precedence = new Map([['NOT', 3], ['AND', 2], ['OR', 1]]);
const symbols = new Map([['!', 'NOT'], ['&', 'AND'], ['|', 'OR']]);

// Convert infix prerequisites to postfix without evaluating learner state.
export function prerequisite(unitId: string, expression: string): AiccPrerequisite | undefined {
  const operators: string[] = [];
  const postfix: string[] = [];
  const optional = new Set<string>();
  let expectOperand = true;
  let star = false;
  for (const [token] of expression.replace(/\*(?=\s)/g, '').matchAll(/[()!&|*]|[^\s()!&|*]+/g)) {
    const op = symbols.get(token) ?? token.toUpperCase();
    if (star && (precedence.has(op) || ['(', ')', '*'].includes(token))) return undefined;
    if (token === '(' || op === 'NOT') {
      if (!expectOperand) return undefined;
      operators.push(op);
    } else if (token === ')') {
      if (expectOperand) return undefined;
      while (operators.length && operators.at(-1) !== '(') postfix.push(operators.pop()!);
      if (operators.pop() !== '(') return undefined;
    } else if (op === 'AND' || op === 'OR') {
      if (expectOperand) return undefined;
      while ((precedence.get(operators.at(-1) ?? '') ?? 0) >= precedence.get(op)!) {
        postfix.push(operators.pop()!);
      }
      operators.push(op);
      expectOperand = true;
    } else if (token === '*') {
      if (!expectOperand) return undefined;
      star = true;
    } else {
      if (!expectOperand) return undefined;
      if (star) optional.add(token);
      postfix.push(token);
      star = false;
      expectOperand = false;
    }
  }
  if (expectOperand || operators.includes('(')) return undefined;
  return { unitId, postfix: postfix.concat(operators.reverse()), optional: [...optional] };
}

export function parseAicc(files: ReadonlyMap<string, string>): ParseResult | undefined {
  const entries = new Map<string, string>();
  for (const name of files.keys()) entries.set(name.toLowerCase(), name);
  for (const [name, manifestFile] of entries) {
    if (name.includes('/') || !name.endsWith('.crs')) continue;
    const stem = name.slice(0, -4);
    const au = entries.get(stem + '.au');
    const des = entries.get(stem + '.des');
    const cst = entries.get(stem + '.cst');
    if (!au || !des || !cst) continue;

    const { fields: course, description: fallback } = readCourse(files.get(manifestFile)!);
    const title = course.get('course_title');
    if (!title) return failure('PARSE', [manifestFile, 'AICC_MISSING_TITLE']);
    const identifier = course.get('course_id');
    const units = readTable(files.get(au)!);
    const descriptors = readTable(files.get(des)!);
    const structure = readTable(files.get(cst)!);
    for (const suffix of ['.pre', '.ort']) {
      const optional = entries.get(stem + suffix);
      if (optional && files.get(optional)?.trim() && !readTable(files.get(optional)!)) {
        return failure('PARSE');
      }
    }
    if (!identifier || !units || !descriptors || !structure) return failure('PARSE');
    const root = structure.find(row => row.block?.toUpperCase() === 'ROOT') ?? structure[0];
    const launchUnit = units.find(unit => unit.system_id === root?.member);
    if (!launchUnit) return failure('PARSE');
    let launchUrl = launchUnit.file_name;
    if (!launchUrl) return failure('PARSE', [manifestFile, 'AICC_MISSING_LAUNCH_URL']);
    // Java appends web_launch after the entire file name, including any fragment.
    if (launchUnit.web_launch?.trim()) {
      launchUrl += (launchUrl.includes('?') ? '&' : '?') + launchUnit.web_launch;
    }
    const unitIds: string[] = [];
    for (const unit of units) {
      if (!unit.system_id) return failure('PARSE');
      unitIds.push(unit.system_id);
    }
    const description = descriptors.find(row => row.system_id === launchUnit.system_id)?.description;
    const knownUnits = new Set(unitIds);
    const prerequisites: AiccPrerequisite[] = [];
    for (const row of structure) {
      if (!row.prerequisites) continue;
      if (!knownUnits.has(row.member)) return failure('PARSE');
      const rule = prerequisite(row.member, row.prerequisites);
      if (!rule) return failure('PARSE');
      prerequisites.push(rule);
    }
    return {
      moduleType: 'AICC', edition: 'AICC', manifestFile, identifier, title,
      description: description || fallback || null, launchUrl, version: course.get('version') || null,
      durationSeconds: 0, multipleLaunchableUnits: unitIds.length > 1, xapiEnabled: files.has('xAPI.js') || files.has('sendStatement.js'),
      ...diagnostics(manifestFile), details: { unitIds, prerequisites },
    };
  }
  return undefined;
}
