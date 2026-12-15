import { decimal, type Element } from './xml.ts';

// Keep authored precision through conversion. Binary rounding changes ties such as 0.12345.
function plain(raw: string): string {
  const [mantissa, exp] = raw.trim().replace(/^[+-]/, '').toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = whole + fraction;
  const point = whole.length + Number(exp ?? 0);
  if (point < -6 || point > digits.length + 1) return String(Math.abs(Number(raw)));
  const left = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0');
  const right = '0'.repeat(Math.max(0, -point)) + digits.slice(Math.max(0, point));
  return left.replace(/^0+(?=\d)/, '') + (right ? '.' + right : '');
}

export function measure(raw: string): string {
  const value = decimal(raw) ?? 1;
  if (Math.abs(value) < 0.00005) return '0.0000';
  if (Math.abs(value) > 1 || decimal(raw) === undefined) return value.toFixed(4);
  const [whole, fraction = ''] = plain(raw).split('.');
  const scaled = Number(whole + fraction.padEnd(4, '0').slice(0, 4)) + Number(fraction[4] >= '5');
  return (value < 0 ? '-' : '') + (scaled / 10000).toFixed(4);
}

export function weight(raw = '1'): string {
  const value = plain(raw);
  if (!value.includes('e')) return value;
  return value.replace(/e/, 'E');
}

export function validThreshold(node: Element): boolean {
  const weight = decimal(node.attr.progressWeight ?? '1');
  const min = decimal(node.attr.minProgressMeasure ?? (node.text.trim() || '1'));
  return weight !== undefined && weight >= 0 && weight <= 1 && min !== undefined && Math.abs(min) <= 1;
}
