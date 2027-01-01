import { completionScore, inRange, limitTime, measure, weight } from './measures.ts';
import { models } from './bindings.ts';
import { decimal, externalXml, type Element } from './xml.ts';
import { Decimal, floating } from './wire.ts';

// Field names and their nested types are supplied by the XML bindings.
export type Fields = Record<string, any>;

export function duration(raw: string): Decimal | null {
  let seconds = 0;
  if (raw.includes(':') && !raw.startsWith('P')) {
    const parts = raw.split(':');
    if (parts.length > 3 || parts.some((v) => decimal(v) === undefined)) return null;
    seconds = parts.reduce((n, part) => n * 60 + Number(part), 0);
  } else {
    if (/^P[^T]*[YM]/.test(raw)) raw = 'PT' + (raw.split('T')[1] ?? '');
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(raw);
    if (m)
      seconds =
        Number(m[1] ?? 0) * 86400 +
        Number(m[2] ?? 0) * 3600 +
        Number(m[3] ?? 0) * 60 +
        Number(m[4] ?? 0);
  }
  if (!Number.isFinite(seconds) || Math.abs(seconds) >= 2 ** 63) return null;
  return new Decimal(seconds ? seconds.toFixed(9) : '0.0');
}

function context(node: Element): Fields {
  const groups = new Map<string, unknown[]>();
  for (const child of node.children) {
    const name = child.name.slice(child.name.lastIndexOf('}') + 1);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(child.children.length ? context(child) : child.text);
  }
  return Object.fromEntries([...groups].map(([k, v]) => [k, v.length === 1 ? v[0] : v]));
}

function lines(value: string): string {
  return value
    .trim()
    .split('\n')
    .map((s) => s.trim())
    .join('\n');
}

function language(node: Element, preserve = false): Fields {
  const text = preserve ? node.text.trim() : lines(node.text);
  return {
    language: node.attr.language ?? node.attr.lang ?? null,
    value: text || (Object.keys(node.attr).length ? null : ''),
  };
}

export class ManifestReader {
  constructor(
    private readonly files: ReadonlyMap<string, string>,
    readonly fourth = false,
  ) {}

  read(node: Element | undefined, kind: string): any {
    if (!node) return null;
    const a = node.attr;
    switch (kind) {
      case 'text':
        return node.text;
      case 'context':
        return context(node);
      case 'threshold': {
        const text = node.text.trim();
        const simple =
          !!text &&
          !['completedByMeasure', 'minProgressMeasure', 'progressWeight'].some((k) => k in a);
        const minimum = a.minProgressMeasure ?? ((simple || !this.fourth) && text || '1');
        return {
          ...(this.fourth ? {
            authoredText: text ? node.text : null,
            authoredCompletedByMeasure: a.completedByMeasure === undefined ? null
              : ['true', '1'].includes(a.completedByMeasure.trim().toLowerCase()),
            authoredMinProgressMeasure: a.minProgressMeasure ?? null,
            authoredProgressWeight: a.progressWeight ?? null,
          } : {}),
          completedByMeasure: ['true', '1'].includes(
            (a.completedByMeasure ?? String(simple)).trim().toLowerCase(),
          ),
          minProgressMeasure: measure(minimum),
          progressWeight: weight(a.progressWeight),
        };
      }
      case 'single':
        return { langString: node.children.length ? language(node.children[0]) : null };
      case 'descriptions':
      case 'langStrings': {
        const strings = node.children
          .filter((c) => /^(lang)?string$/i.test(c.name))
          .map((c) => language(c, kind === 'descriptions'));
        return { langStrings: strings.length ? strings : null };
      }
      case 'vocab':
        return node.children[0]?.text ?? (node.text || null);
      case 'vocabulary':
        if (node.child('value')?.child('langstring')) {
          return { source: '', value: node.name === 'role' ? 'unknown' : 'UNKNOWN' };
        }
    }
    const result: Fields = {};
    const attributes = new Map(Object.entries(a).map(([k, v]) => [k.toLowerCase(), v]));
    const children = new Map<string, Element[]>();
    for (const child of node.children) {
      const key =
        child.name === 'objectives' && child.namespace.includes('/adlseq')
          ? 'adlobjectives'
          : child.name.toLowerCase();
      if (!children.has(key)) children.set(key, []);
      children.get(key)!.push(child);
    }
    for (const [key, [name, binding, fallback]] of Object.entries(models[kind])) {
      const scoped = binding.startsWith('fourth:');
      if (scoped && !this.fourth) continue;
      const type = scoped ? binding.slice('fourth:'.length) : binding;
      let source = name.toLowerCase();
      if (source === 'metadataschema' && children.has('metadatascheme')) source = 'metadatascheme';
      if (kind === 'time' && source === 'duration' && children.has('datetime')) source = 'datetime';
      if (source === 'appearance' && children.has('appearence')) source = 'appearence';
      let nodes = children.get(source);
      if (kind === 'objectives' || kind === 'objective') {
        nodes = nodes?.filter(child => child.name === name);
        if (!nodes?.length) nodes = undefined;
      }
      const child = nodes?.at(-1);
      const raw = source === '#' ? node.text || undefined : (child?.text ?? attributes.get(source));
      const field =
        ['educational', 'rights'].includes(kind) && key === 'descriptions' ? 'descriptions' : type;
      let value: any = fallback;
      if (field.startsWith('*')) value = nodes?.map((c) => this.read(c, field.slice(1))) ?? null;
      else if (field === 'text') value = raw ?? fallback;
      else if (field === 'decimal') {
        const score = raw && completionScore(raw);
        if (score) value = new Decimal(score);
      } else if (field === 'bool') {
        if (raw !== undefined) value = ['true', '1'].includes(raw.trim().toLowerCase());
      } else if (field === 'int' || field === 'float') {
        const n = decimal(raw);
        if (n !== undefined) value = field === 'float' ? floating(n) : n;
        else if (field === 'float' && typeof fallback === 'number') value = floating(fallback);
      } else if (field === 'duration') {
        if (raw !== undefined || kind === 'time') {
          const text = kind === 'limits' ? limitTime(raw ?? '') : raw ?? '';
          value = duration(text) ?? new Decimal('0.0');
        }
      } else if (child) value = this.read(child, field);
      if (typeof value === 'string') {
        if (key === 'measureThreshold') {
          const n = decimal(value);
          const valid = this.fourth ? inRange(value, true) : n !== undefined && Math.abs(n) <= 1;
          value = valid ? measure(value) : null;
        }
        if (key === 'minimumPercent')
          value = this.fourth ? completionScore(value) ?? null
            : decimal(value) === undefined ? null : String(Number(value));
        if (key === 'targetObjectiveID') {
          try {
            value = this.fourth ? value.replace(/%(?:20|09|0a|0d)/gi, ' ') : decodeURIComponent(value);
          } catch {
            /* Keep malformed percent literals. */
          }
          value = value.trim().replace(/\s+/g, ' ');
        }
        if (
          key === 'objectiveID' ||
          (kind.endsWith('2004') && ['identifier', 'identifierref', 'default'].includes(key))
        )
          value = value.trim();
      }
      result[key] = value;
    }
    if (
      (kind === 'metadata' || kind === 'componentMetadata') &&
      result.location &&
      /\.xml$/i.test(result.location)
    ) {
      const source = this.files.get(result.location);
      if (source !== undefined) result.lom = this.read(externalXml(source), 'lom');
    }
    if (kind === 'meta') for (const entry of result.contribute ?? []) delete entry.centities;
    if (kind === 'localized' && node.name === 'langstring' && result.value)
      result.value = lines(result.value);
    return result;
  }
}
