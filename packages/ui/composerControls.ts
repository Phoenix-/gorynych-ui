export function composerControls(input: unknown[]) {
  const options: {
    id: string;
    name: string;
    category: string;
    value: string;
    options: { id: string; name: string; description?: string; group?: { id: string; name: string } }[];
  }[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    if (
      o.type !== 'select' ||
      typeof o.id !== 'string' ||
      typeof o.name !== 'string' ||
      typeof o.currentValue !== 'string' ||
      typeof o.category !== 'string' ||
      !['model', 'model_config', 'thought_level'].includes(o.category) ||
      /permission|approval|(^|[_-])mode($|[_-])/i.test(o.id) ||
      !Array.isArray(o.options)
    )
      continue;
    const values: (typeof options)[number]['options'] = [];
    const add = (rawValue: unknown, group?: { id: string; name: string }) => {
      if (!rawValue || typeof rawValue !== 'object') return;
      const v = rawValue as Record<string, unknown>;
      if (typeof v.value !== 'string' || typeof v.name !== 'string') return;
      values.push({
        id: v.value,
        name: v.name,
        ...(typeof v.description === 'string' ? { description: v.description } : {}),
        ...(group ? { group } : {}),
      });
    };
    for (const item of o.options) {
      if (item && typeof item === 'object' && Array.isArray((item as Record<string, unknown>).options)) {
        const g = item as Record<string, unknown>;
        if (typeof g.group !== 'string' || typeof g.name !== 'string') continue;
        for (const v of g.options as unknown[]) add(v, { id: g.group, name: g.name });
      } else add(item);
    }
    if (values.length && values.some((v) => v.id === o.currentValue))
      options.push({
        id: o.id,
        name: o.name,
        category: o.category,
        value: o.currentValue,
        options: values,
      });
  }
  return { modes: [], options };
}
