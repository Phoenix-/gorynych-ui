import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { Readable, Writable } from 'node:stream';
import { ndJsonStream, type Stream } from '@agentclientprotocol/sdk';

export type TransportOptions =
  | { kind: 'pipe'; path: string }
  | { kind: 'stdio'; command: string; args: string[] };

export async function openTransport(
  options: TransportOptions,
  signal?: AbortSignal,
): Promise<{
  stream: Stream;
  closed: Promise<void>;
  close(): Promise<void>;
}> {
  signal?.throwIfAborted();
  const child =
    options.kind === 'stdio'
      ? spawn(options.command, options.args, { stdio: ['pipe', 'pipe', 'ignore'], shell: false })
      : undefined;
  const socket = options.kind === 'pipe' ? connect(options.path) : undefined;
  const input = child?.stdout ?? socket!;
  const output = child?.stdin ?? socket!;
  // Install error handlers immediately, including while waiting for startup.
  input.on('error', () => {});
  output.on('error', () => {});
  child?.on('error', () => {});
  let resolveClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener('abort', stop);
    input.destroy();
    output.destroy();
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
    resolveClosed();
  };
  signal?.addEventListener('abort', stop, { once: true });
  // Preserve the error on the readable side when the writable side fails.
  output.on('error', (error) => {
    if (input !== output && !input.destroyed) input.destroy(error);
    stop();
  });
  input.on('error', () => stop());
  input.on('end', stop);
  input.on('close', () => resolveClosed());
  child?.on('exit', () => {
    output.destroy();
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const target = child ?? socket!;
      const ready = () => {
        cleanup();
        resolve();
      };
      const fail = (error: Error) => {
        cleanup();
        reject(error);
      };
      const abort = () => {
        cleanup();
        reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      const cleanup = () => {
        target.removeListener(child ? 'spawn' : 'connect', ready);
        target.removeListener('error', fail);
        signal?.removeEventListener('abort', abort);
      };
      target.once(child ? 'spawn' : 'connect', ready);
      target.once('error', fail);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  } catch (error) {
    stop();
    throw error;
  }
  const stream = ndJsonStream(
    Writable.toWeb(output) as WritableStream<Uint8Array>,
    Readable.toWeb(input) as ReadableStream<Uint8Array>,
  );
  return {
    stream,
    closed,
    async close() {
      stop();
    },
  };
}
