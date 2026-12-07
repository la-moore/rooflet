import type {GenerationRequest, GenerationResponse} from './generationWorker.ts';

export type GeneratedParts = Extract<GenerationResponse, {type: 'result'}>['parts'];
type Done = (error: string | null, parts?: GeneratedParts) => void;

// Talks to the generation worker; each request is answered once, in order.
export function createGenerator(onReady: () => void, onFail: (error: string) => void) {
  const worker = new Worker(new URL('./generationWorker.ts', import.meta.url), {type: 'module'});
  const pending = new Map<number, Done>();
  let nextId = 0;
  worker.onmessage = ({data}: MessageEvent<GenerationResponse>) => {
    if (data.type === 'ready') return onReady();
    if (data.type === 'failed') return onFail(data.error);
    const done = pending.get(data.id);
    pending.delete(data.id);
    if (data.type === 'result') done?.(null, data.parts);
    else done?.(data.error);
  };
  worker.onerror = event => {
    const error = event.message || 'Generation worker failed';
    onFail(error);
    for (const done of pending.values()) done(error);
    pending.clear();
  };
  return {
    run(cells: Iterable<string>, options: GenerationRequest['options'], rules: GenerationRequest['rules'], done: Done) {
      const id = ++nextId;
      pending.set(id, done);
      // Rules come from reactive editor state, which cannot be cloned into a worker as-is.
      const request: GenerationRequest = {id, cells: [...cells], options, rules: JSON.parse(JSON.stringify(rules))};
      worker.postMessage(request);
    },
    dispose() {
      worker.terminate();
      pending.clear();
    },
  };
}
