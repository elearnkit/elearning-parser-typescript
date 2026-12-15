/** JSON decimals keep their authored scale even when the value is an integer. */
export class Decimal {
  constructor(readonly text: string) {
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:E[+-]?\d+)?$/.test(text)) {
      throw new TypeError('Invalid decimal');
    }
  }
}

export function floating(value: number): Decimal {
  const magnitude = Math.abs(value);
  if (magnitude && (magnitude < 1e-3 || magnitude >= 1e7)) {
    const [mantissa, exponent] = value.toExponential().split('e');
    return new Decimal(
      (mantissa.includes('.') ? mantissa : mantissa + '.0') + 'E' + Number(exponent),
    );
  }
  return new Decimal(Number.isInteger(value) ? value.toFixed(1) : String(value));
}

function quote(value: string): string {
  return JSON.stringify(value).replace(/\\\\|\\u[0-9a-f]{4}/g, (token) =>
    token.startsWith('\\u') ? '\\u' + token.slice(2).toUpperCase() : token,
  );
}

/** Traverse deep AICC expressions without consuming one call frame per AST node. */
export function encode(value: unknown): string {
  const output: string[] = [];
  const stack: ({ value: unknown } | string)[] = [{ value }];
  while (stack.length) {
    const token = stack.pop()!;
    if (typeof token === 'string') {
      output.push(token);
      continue;
    }
    const current = token.value;
    if (current instanceof Decimal) output.push(current.text);
    else if (typeof current === 'string') output.push(quote(current));
    else if (Array.isArray(current)) {
      output.push('[');
      stack.push(']');
      for (let i = current.length - 1; i >= 0; i--) {
        stack.push({ value: current[i] });
        if (i) stack.push(',');
      }
    } else if (current !== null && typeof current === 'object') {
      output.push('{');
      stack.push('}');
      const fields = current as Record<string, unknown>;
      // Explicit sort also preserves lexical order for integer-like keys.
      const keys = Object.keys(fields).sort();
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        stack.push({ value: fields[k] }, quote(k) + ':');
        if (i) stack.push(',');
      }
    } else {
      if (current === undefined || (typeof current === 'number' && !Number.isFinite(current))) {
        throw new TypeError('Invalid JSON value');
      }
      output.push(JSON.stringify(current));
    }
  }
  return output.join('');
}
