import { useRef, useState, type FormEvent } from 'react';
import { choices, supported, validate, type Field, type Value } from './interactionForm';

export interface InteractionProps {
  request: { id: string; method: string; params: any };
  answer: (result: unknown) => void;
}

const card = {
  border: '1px solid var(--vscode-panel-border, #555)',
  borderRadius: 6,
  padding: 12,
  margin: '8px 0',
};
const row = { display: 'flex', flexWrap: 'wrap' as const, gap: 8, marginTop: 10 };
const pre = {
  whiteSpace: 'pre-wrap' as const,
  overflowWrap: 'anywhere' as const,
  maxHeight: 240,
  overflow: 'auto',
};

export function Interaction(props: InteractionProps) {
  return <InteractionCard key={props.request.id} {...props} />;
}

function InteractionCard({ request, answer }: InteractionProps) {
  const p = request.params ?? {};
  const schema = p.requestedSchema;
  const fields: Record<string, Field> =
    schema?.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? schema.properties
      : {};
  const required: string[] = Array.isArray(schema?.required)
    ? schema.required.filter((v: unknown) => typeof v === 'string')
    : [];
  const [values, setValues] = useState<Record<string, Value>>(() =>
    Object.fromEntries(
      Object.entries(fields)
        .filter(
          ([, f]) =>
            f &&
            f.default != null &&
            (typeof f.default === 'string' ||
              typeof f.default === 'number' ||
              typeof f.default === 'boolean' ||
              (Array.isArray(f.default) && f.default.every((x) => typeof x === 'string'))),
        )
        .map(([k, f]) => [k, f.default as Value]),
    ),
  );
  const [error, setError] = useState('');
  const answered = useRef(false);
  const respond = (result: unknown) => {
    if (!answered.current) {
      answered.current = true;
      answer(result);
    }
  };
  const set = (key: string, value: Value | undefined) =>
    setValues((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[key];
      else
        Object.defineProperty(next, key, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      return next;
    });
  if (request.method === 'session/request_permission') {
    const tool = p.toolCall ?? p.subject ?? {};
    const details = JSON.stringify(tool, null, 2);
    const options = Array.isArray(p.options) ? p.options : [];
    return (
      <section style={card} aria-label="Permission request">
        <strong>Permission requested</strong>
        {typeof tool.title === 'string' && <p>{tool.title}</p>}
        {details && <pre style={pre}>{details}</pre>}
        <div style={row}>
          {options
            .filter((o: any) => typeof o?.optionId === 'string' && typeof o?.name === 'string')
            .map((o: any) => (
              <button
                type="button"
                key={o.optionId}
                onClick={() => respond({ outcome: { outcome: 'selected', optionId: o.optionId } })}
              >
                {o.name}
                {o.kind ? ` (${o.kind})` : ''}
              </button>
            ))}
          <button type="button" onClick={() => respond({ outcome: { outcome: 'cancelled' } })}>
            Cancel
          </button>
        </div>
      </section>
    );
  }
  if (request.method !== 'elicitation/create')
    return (
      <section style={card} role="status">
        Unsupported request: {request.method}
      </section>
    );
  const formSupported =
    (p.mode === undefined || p.mode === 'form') &&
    schema &&
    schema.type === 'object' &&
    schema.properties &&
    typeof schema.properties === 'object' &&
    !Array.isArray(schema.properties) &&
    required.every((k) => Object.hasOwn(fields, k)) &&
    Object.values(fields).every(supported);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formSupported) return;
    const issue = validate(fields, required, values);
    if (issue) {
      setError(issue);
      return;
    }
    const content = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
    respond({ action: 'accept', content });
  };
  return (
    <section style={card} aria-label="Information request">
      <strong>Information requested</strong>
      {typeof p.message === 'string' && <p style={{ whiteSpace: 'pre-wrap' }}>{p.message}</p>}
      {!formSupported && <p role="status">This request contains an unsupported form or mode.</p>}
      <form onSubmit={submit}>
        {formSupported &&
          Object.entries(fields).map(([key, f], index) => {
            const id = `interaction-${index}`;
            const opts = choices(f);
            const value = values[key];
            const requiredField = required.includes(key);
            return (
              <div key={key} style={{ margin: '10px 0' }}>
                {f.type === 'array' ? (
                  <fieldset>
                    <legend>
                      {f.title || key}
                      {requiredField ? ' *' : ''}
                    </legend>
                    {f.description && <p>{f.description}</p>}
                    {opts?.map((o) => (
                      <label key={o.value} style={{ display: 'block' }}>
                        <input
                          type="checkbox"
                          checked={Array.isArray(value) && value.includes(o.value)}
                          onChange={(e) => {
                            const prior = Array.isArray(value) ? value : [];
                            set(
                              key,
                              e.target.checked
                                ? [...prior, o.value]
                                : prior.filter((x) => x !== o.value),
                            );
                          }}
                        />{' '}
                        {o.label}
                        {o.description && <span> - {o.description}</span>}
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <>
                    <label htmlFor={id}>
                      {f.title || key}
                      {requiredField ? ' *' : ''}
                    </label>
                    {f.description && <p id={`${id}-help`}>{f.description}</p>}
                    {opts ? (
                      <select
                        id={id}
                        aria-describedby={f.description ? `${id}-help` : undefined}
                        value={typeof value === 'string' ? value : ''}
                        required={requiredField}
                        onChange={(e) => set(key, e.target.value || undefined)}
                      >
                        <option value="">Select...</option>
                        {opts.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                            {o.description ? ` - ${o.description}` : ''}
                          </option>
                        ))}
                      </select>
                    ) : f.type === 'boolean' ? (
                      <select
                        id={id}
                        aria-describedby={f.description ? `${id}-help` : undefined}
                        value={typeof value === 'boolean' ? String(value) : ''}
                        required={requiredField}
                        onChange={(e) =>
                          set(key, e.target.value === '' ? undefined : e.target.value === 'true')
                        }
                      >
                        <option value="">Select...</option>
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </select>
                    ) : (
                      <input
                        id={id}
                        aria-describedby={f.description ? `${id}-help` : undefined}
                        type={
                          f.type === 'integer' || f.type === 'number'
                            ? 'number'
                            : ['email', 'date', 'datetime-local'].includes(f.format ?? '')
                              ? f.format
                              : f.format === 'uri'
                                ? 'url'
                                : 'text'
                        }
                        step={f.type === 'integer' ? 1 : f.type === 'number' ? 'any' : undefined}
                        value={typeof value === 'string' || typeof value === 'number' ? value : ''}
                        required={requiredField}
                        min={f.minimum}
                        max={f.maximum}
                        minLength={f.minLength}
                        maxLength={f.maxLength}
                        pattern={f.pattern}
                        onChange={(e) =>
                          set(
                            key,
                            e.target.value === ''
                              ? undefined
                              : f.type === 'number' || f.type === 'integer'
                                ? e.target.valueAsNumber
                                : e.target.value,
                          )
                        }
                      />
                    )}
                  </>
                )}
              </div>
            );
          })}
        {error && <p role="alert">{error}</p>}
        <div style={row}>
          {formSupported && <button type="submit">Submit</button>}
          <button type="button" onClick={() => respond({ action: 'decline' })}>
            Decline
          </button>
          <button type="button" onClick={() => respond({ action: 'cancel' })}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
