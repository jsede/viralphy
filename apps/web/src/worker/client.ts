/**
 * Typed async RPC client for phylo.worker.ts.
 * Tracks exact off-thread execution timings for UI diagnostics and performance QA gates.
 */

import type {
  WorkerRequestEnvelope,
  WorkerRequestPayload,
  WorkerResponseEnvelope,
  WorkerResultMap,
} from './protocol.js';

interface PendingCall {
  resolve: (value: { data: unknown; elapsedMs: number }) => void;
  reject: (err: Error) => void;
}

class PhyloWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./phylo.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent<WorkerResponseEnvelope>) => {
        const msg = ev.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve({ data: msg.result, elapsedMs: msg.elapsedMs });
        } else {
          entry.reject(new Error(msg.error));
        }
      };
      this.worker.onerror = (ev) => {
        const err = new Error(ev.message || 'Phylo worker execution error');
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
      };
    }
    return this.worker;
  }

  async call<T extends WorkerRequestPayload['type']>(
    payload: Extract<WorkerRequestPayload, { type: T }>
  ): Promise<{ data: WorkerResultMap[T]; elapsedMs: number }> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: (val) => resolve(val as { data: WorkerResultMap[T]; elapsedMs: number }),
        reject,
      });
      const env: WorkerRequestEnvelope = { id, payload };
      worker.postMessage(env);
    });
  }
}

export const phyloWorker = new PhyloWorkerClient();
