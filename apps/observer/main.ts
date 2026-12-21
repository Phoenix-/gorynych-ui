import { parseArgs } from 'node:util';
import { isAbsolute } from 'node:path';
import { observe, type Request } from '../../packages/gorynych/observer.ts';

const usage = `Usage: node apps/observer/main.ts <list | show ID | watch ID> --agent NAME [options]
  --all             Include all advertised agents (list only)
  --cwd PATH        Absolute directory filter or known session directory
  --service PATH    Bridge executable (default Gorynych.Service on PATH)
  --timeout MS      Deadline for initial discovery or replay (default 120000)
Output is newline-delimited JSON. Use Ctrl+C to stop following a session.`;

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      agent: { type: 'string' },
      all: { type: 'boolean' },
      cwd: { type: 'string' },
      service: { type: 'string', default: 'Gorynych.Service' },
      timeout: { type: 'string', default: '120000' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return console.log(usage);
  const [kind, sessionId] = positionals;
  const ms = Number(values.timeout);
  if (
    !values.agent ||
    !values.service ||
    (values.cwd !== undefined && !isAbsolute(values.cwd)) ||
    !Number.isInteger(ms) ||
    ms < 1 ||
    ms > 2147483647
  )
    throw new Error(usage);
  let request: Request;
  if (kind === 'list' && positionals.length === 1)
    request = { kind, all: !!values.all, cwd: values.cwd };
  else if ((kind === 'show' || kind === 'watch') && sessionId && positionals.length === 2 && !values.all)
    request = { kind, sessionId, cwd: values.cwd };
  else throw new Error(usage);

  const controller = new AbortController();
  const interrupt = () => {
    process.exitCode = 130;
    controller.abort(new Error('Interrupted'));
  };
  process.once('SIGINT', interrupt);
  const timer = setTimeout(() => controller.abort(new Error('Observer timed out')), ms);
  try {
    await observe(
      { command: values.service, agent: values.agent },
      request,
      controller.signal,
      (event) => {
        clearTimeout(timer);
        console.log(JSON.stringify(event));
      },
    );
  } catch (error) {
    throw controller.signal.reason ?? error;
  } finally {
    clearTimeout(timer);
    process.off('SIGINT', interrupt);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode ||= 1;
});
