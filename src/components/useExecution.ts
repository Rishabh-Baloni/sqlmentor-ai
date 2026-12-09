'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ExecutionClient, type WorkerLike } from '../engine/client';

export type EngineState = { status: 'loading' } | { status: 'ready'; version: string } | { status: 'failed'; message: string };

const unsupported = () => typeof Worker === 'undefined' || typeof WebAssembly === 'undefined';

const createWorker = () => {
  if (unsupported()) {
    throw new Error('This browser does not support Web Workers and WebAssembly.');
  }
  return new Worker(new URL('../engine/sqlite.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
};

export function useExecution() {
  const client = useRef<ExecutionClient | null>(null);
  const [engine, setEngine] = useState<EngineState>({ status: 'loading' });

  const getClient = useCallback(() => (client.current ??= new ExecutionClient({ createWorker })), []);

  const load = useCallback(() => {
    const mine = getClient();
    // Ignore a client that was disposed meanwhile (React mounts twice in development).
    const stale = () => client.current !== mine;
    mine
      .ready()
      .then(
        (version) => {
          if (!stale()) setEngine({ status: 'ready', version });
        },
        (error: Error) => {
          if (stale()) return;
          console.error(error);
          setEngine({
            status: 'failed',
            message: unsupported()
              ? 'This browser cannot run the SQL engine: it needs Web Workers and WebAssembly.'
              : 'Could not load the SQL engine. Check your connection and try again.',
          });
        },
      );
  }, [getClient]);

  useEffect(() => {
    load();
    return () => {
      client.current?.dispose();
      client.current = null;
    };
  }, [load]);

  const retry = useCallback(() => {
    setEngine({ status: 'loading' });
    load();
  }, [load]);

  return { engine, retry, getClient };
}
