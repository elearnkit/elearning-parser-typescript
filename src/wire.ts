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

/** Sort keys explicitly, including integer-like keys normally reordered by JSON.stringify. */
export function encode(value: unknown): string {
  if (value instanceof Decimal) return value.text;
  if (Array.isArray(value)) return '[' + value.map(encode).join(',') + ']';
  if (typeof value === 'string') return quote(value);
  if (value !== null && typeof value === 'object') {
    const fields = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(fields)
        .sort()
        .map((k) => quote(k) + ':' + encode(fields[k]))
        .join(',') +
      '}'
    );
  }
  if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
    throw new TypeError('Invalid JSON value');
  }
  return JSON.stringify(value);
}
