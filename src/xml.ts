import { SaxesParser } from 'saxes';

/** XML decimal values cannot use JavaScript hexadecimal literals or nonfinite numbers. */
export function decimal(value?: string): number | undefined {
  const text = value?.trim();
  if (!text || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text)) return undefined;
  const result = Number(text);
  return Number.isFinite(result) ? result : undefined;
}

export class Element {
  text = '';
  children: Element[] = [];
  readonly name: string;
  readonly attr: Record<string, string>;

  constructor(
    name: string, attr: Record<string, string>, readonly namespace: string,
    readonly declaredNamespaces: readonly string[],
  ) {
    this.name = name;
    this.attr = attr;
  }

  child(name: string): Element | undefined {
    return this.children.find(node => node.name === name);
  }

  all(name: string): Element[] {
    return this.children.filter(node => node.name === name);
  }

  *descendants(name: string): Generator<Element> {
    for (const child of this.children) {
      if (child.name === name) yield child;
      yield* child.descendants(name);
    }
  }

  value(name: string): string {
    return this.child(name)?.text.trim() ?? '';
  }
}

/** Strict well-formedness, no external document loading or custom DTDs. */
export function xml(source: string): Element | undefined {
  const parser = new SaxesParser({ xmlns: true });
  const stack: Element[] = [];
  let root: Element | undefined;
  let cmi5Namespace: string | undefined;
  parser.on('doctype', () => { throw new Error('Unsupported DTD'); });
  parser.on('opentag', tag => {
    if (stack.length >= 128) throw new Error('Too many levels');
    // Preserve foreign names in cmi5 so extensions cannot replace core elements or attributes.
    if (!root && tag.local === 'courseStructure') cmi5Namespace = tag.uri;
    const name = cmi5Namespace !== undefined && tag.uri !== cmi5Namespace
      ? '{' + tag.uri + '}' + tag.local : tag.local;
    const attributes = Object.values(tag.attributes).filter(a => a.prefix !== 'xmlns' && a.name !== 'xmlns');
    const node = new Element(
      name, Object.fromEntries(attributes.map(a => [
        cmi5Namespace === undefined ? a.local : a.name, a.value,
      ])), tag.uri,
      Object.values(tag.ns),
    );
    if (!root) root = node;
    else stack.at(-1)?.children.push(node);
    stack.push(node);
  });
  const append = (text: string) => {
    const current = stack.at(-1);
    if (current) current.text += text;
  };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => stack.pop());
  try {
    parser.write(source).close();
    return root;
  } catch {
    return undefined;
  }
}

/** Legacy external LOM writers may leave an unescaped ampersand in a URL or vCard. */
export function externalXml(source: string): Element | undefined {
  const root = xml(source);
  if (root || !source.includes('&')) return root;
  // Skip each literal span in one pass. Delimiters inside it are ordinary text.
  const opener = /<!--|<\?|<!\[CDATA\[/g;
  const closers: Record<string, string> = { '<!--': '-->', '<?': '?>', '<![CDATA[': ']]>' };
  const chunks: string[] = [];
  let offset = 0;
  while (true) {
    const match = opener.exec(source);
    const end = match?.index ?? source.length;
    chunks.push(source.slice(offset, end).replace(/&(?!(?:#|[A-Za-z])[A-Za-z0-9]*;)/g, '&amp;'));
    if (!match) return xml(chunks.join(''));
    const delimiter = closers[match[0]];
    const close = source.indexOf(delimiter, opener.lastIndex);
    if (close < 0) return undefined;
    offset = close + delimiter.length;
    chunks.push(source.slice(end, offset));
    opener.lastIndex = offset;
  }
}
