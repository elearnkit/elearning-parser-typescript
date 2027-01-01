import { decimal, type Element } from './xml.ts';

// SCORM limit conditions use only the time part of an ISO period.
export function limitTime(value: string): string {
  return value.replace(/^P(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?=T|$)/, 'P');
}

// Keep authored precision through conversion. Binary rounding changes ties such as 0.12345.
function parts(raw: string): { digits: string; scale: number } {
  const [mantissa, exp] = raw.trim().replace(/^[+-]/, '').toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = (whole + fraction).replace(/^0+/, '') || '0';
  return { digits, scale: fraction.length - Number(exp ?? 0) };
}

// Validate the signed 32-bit scale before formatting, without rounding the coefficient.
export function completionScore(raw: string): string | undefined {
  const text = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return undefined;
  const { digits, scale } = parts(text);
  if (scale < -2147483648 || scale > 2147483647) return undefined;
  return (text.startsWith('-') && digits !== '0' ? '-' : '') + weight(text);
}

export function measure(raw: string): string {
  if (decimal(raw) === undefined) return '1.0000';
  const { digits, scale } = parts(raw);
  const split = digits.length - scale + 4;
  if (split < 0 || digits === '0') return '0.0000';
  if (split > 5) return Number(raw).toFixed(4);
  const scaled = Number(digits.slice(0, split).padEnd(split, '0')) + Number(digits[split] >= '5');
  return (scaled && raw.trim().startsWith('-') ? '-' : '') + (scaled / 10000).toFixed(4);
}

// BigDecimal uses scientific notation below exponent -6 or for a negative scale.
export function weight(raw = '1'): string {
  const { digits, scale } = parts(raw);
  const exponent = digits.length - scale - 1;
  if (scale < 0 || exponent < -6) {
    const significand = digits.length === 1 ? digits : digits[0] + '.' + digits.slice(1);
    return significand + 'E' + (exponent >= 0 ? '+' : '') + exponent;
  }
  if (!scale) return digits;
  const padded = digits.padStart(scale + 1, '0');
  return padded.slice(0, -scale) + '.' + padded.slice(-scale);
}

// Compare the significant digits directly. A binary float rounds 1.0000000000000001 to 1.
export function inRange(raw: string, signed: boolean): boolean {
  if (decimal(raw) === undefined) return false;
  const { digits, scale } = parts(raw);
  if (!Number.isInteger(scale) || Math.abs(scale) > 2147483647) return false;
  if (digits === '0') return true;
  if (!signed && raw.trim().startsWith('-')) return false;
  return digits.length <= scale ||
    (digits.length === scale + 1 && /^10*$/.test(digits));
}

export function validThreshold(node: Element): boolean {
  return inRange(node.attr.progressWeight ?? '1', false) &&
    inRange(node.attr.minProgressMeasure ?? (node.text.trim() || '1'), true);
}
