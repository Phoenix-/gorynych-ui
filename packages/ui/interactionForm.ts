export type Field = {
  type: string;
  title?: string;
  description?: string;
  default?: unknown;
  enum?: string[];
  enumNames?: string[];
  oneOf?: Choice[];
  items?: { type?: string; enum?: string[]; anyOf?: Choice[] };
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
};
type Choice = { const: string; title: string; description?: string };
export type Value = string | number | boolean | string[];
export function choices(
  field: Field,
): { value: string; label: string; description?: string }[] | undefined {
  const item = field.type === 'array' ? field.items : field;
  if (!item || (field.type === 'array' && item.type && item.type !== 'string')) return undefined;
  const titled = field.type === 'array' ? field.items?.anyOf : field.oneOf;
  const values = item.enum;
  if (titled && values) return undefined;
  if (
    Array.isArray(titled) &&
    titled.length &&
    titled.every((x) => typeof x.const === 'string' && typeof x.title === 'string')
  )
    return titled.map((x) => ({ value: x.const, label: x.title, description: x.description }));
  if (Array.isArray(values) && values.length && values.every((x) => typeof x === 'string'))
    return values.map((value, i) => ({ value, label: field.enumNames?.[i] ?? value }));
  return undefined;
}
export function supported(field: Field): boolean {
  if (!field || typeof field !== 'object') return false;
  if (field.type === 'array') return !!choices(field);
  if (field.type === 'string' && (field.enum != null || field.oneOf != null)) return !!choices(field);
  return ['string', 'integer', 'number', 'boolean'].includes(field.type);
}
export function validate(
  fields: Record<string, Field>,
  required: string[],
  values: Record<string, Value>,
): string | undefined {
  for (const [key, f] of Object.entries(fields)) {
    if (!supported(f)) return `Unsupported field: ${key}`;
    const v = values[key];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) {
      if (required.includes(key) || (Array.isArray(v) && (f.minItems ?? 0) > 0))
        return `Complete ${f.title || key}.`;
      continue;
    }
    const c = choices(f);
    if (
      c &&
      (Array.isArray(v) ? v.some((x) => !c.some((o) => o.value === x)) : !c.some((o) => o.value === v))
    )
      return `Invalid choice for ${f.title || key}.`;
    if (
      Array.isArray(v) &&
      ((f.minItems != null && v.length < f.minItems) || (f.maxItems != null && v.length > f.maxItems))
    )
      return `Check the number of choices for ${f.title || key}.`;
    if (
      typeof v === 'string' &&
      ((f.minLength != null && v.length < f.minLength) ||
        (f.maxLength != null && v.length > f.maxLength))
    )
      return `Check the length of ${f.title || key}.`;
    if (
      typeof v === 'number' &&
      (!Number.isFinite(v) ||
        (f.type === 'integer' && !Number.isInteger(v)) ||
        (f.minimum != null && v < f.minimum) ||
        (f.maximum != null && v > f.maximum))
    )
      return `Check the value of ${f.title || key}.`;
  }
  return undefined;
}
