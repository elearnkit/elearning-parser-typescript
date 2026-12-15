import { SaxesParser } from 'saxes';

/** Manifest elements are addressed by local name regardless of namespace prefix. */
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
  parser.on('doctype', () => { throw new Error('Unsupported DTD'); });
  parser.on('opentag', tag => {
    if (stack.length >= 128) throw new Error('Too many levels');
    const attributes = Object.values(tag.attributes).filter(a => a.prefix !== 'xmlns');
    const node = new Element(
      tag.local, Object.fromEntries(attributes.map(a => [a.local, a.value])), tag.uri,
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
