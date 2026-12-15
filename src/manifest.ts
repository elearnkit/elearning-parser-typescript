import { measure, weight } from './measures.ts';
import { models } from './bindings.ts';
import { decimal, externalXml, type Element } from './xml.ts';
import { Decimal, floating } from './wire.ts';

// Field names and their nested types are supplied by the XML bindings.
export type Fields = Record<string, any>;

export function duration(raw: string): Decimal {
  let seconds = 0;
  if (raw.includes(':') && !raw.startsWith('P')) {
    seconds = raw.split(':').reduce((n, part) => n * 60 + Number(part), 0);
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
  return new Decimal(seconds && Number.isFinite(seconds) ? seconds.toFixed(9) : '0.0');
}

function context(node: Element): Fields {
  return Object.fromEntries(
    node.children.map((child) => [child.name, child.children.length ? context(child) : child.text]),
  );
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
  constructor(private readonly files: ReadonlyMap<string, string>) {}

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
        const minimum = a.minProgressMeasure ?? (text || '1');
        return {
          completedByMeasure: ['true', '1'].includes(
            (a.completedByMeasure ?? String(simple)).toLowerCase(),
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
    for (const [key, [name, type, fallback]] of Object.entries(models[kind])) {
      let source = name.toLowerCase();
      if (source === 'metadataschema' && children.has('metadatascheme')) source = 'metadatascheme';
      if (kind === 'time' && source === 'duration' && children.has('datetime')) source = 'datetime';
      if (source === 'appearance' && children.has('appearence')) source = 'appearence';
      const nodes = children.get(source);
      const child = nodes?.at(-1);
      const raw = source === '#' ? node.text || undefined : (child?.text ?? attributes.get(source));
      const field =
        ['educational', 'rights'].includes(kind) && key === 'descriptions' ? 'descriptions' : type;
      let value: any = fallback;
      if (field.startsWith('*')) value = nodes?.map((c) => this.read(c, field.slice(1))) ?? null;
      else if (field === 'text') value = raw ?? fallback;
      else if (field === 'bool') {
        if (raw !== undefined) value = ['true', '1'].includes(raw.trim().toLowerCase());
      } else if (field === 'int' || field === 'float') {
        const n = decimal(raw);
        if (n !== undefined) value = field === 'float' ? floating(n) : n;
        else if (field === 'float' && typeof fallback === 'number') value = floating(fallback);
      } else if (field === 'duration') {
        if (raw !== undefined || kind === 'time') value = duration(raw ?? '');
      } else if (child) value = this.read(child, field);
      if (typeof value === 'string') {
        if (key === 'measureThreshold') value = measure(value);
        if (key === 'minimumPercent') value = String(Number(value));
        if (key === 'targetObjectiveID') {
          try {
            value = decodeURIComponent(value);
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
    if (kind === 'metadata' && result.location && /\.xml$/i.test(result.location)) {
      const source = this.files.get(result.location);
      if (source !== undefined) result.lom = this.read(externalXml(source), 'lom');
    }
    if (['resource2004', 'item2004', 'org2004', 'file'].includes(kind) && result.metadata) {
      delete result.metadata.schema;
      delete result.metadata.schemaVersion;
    }
    if (kind === 'meta') for (const entry of result.contribute ?? []) delete entry.centities;
    if (kind === 'localized' && node.name === 'langstring' && result.value)
      result.value = lines(result.value);
    return result;
  }
}
