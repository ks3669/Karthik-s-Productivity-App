import type { SchedulePredictor } from '../types';
import { scoreEmbedding, validateBgeHeads } from './bgeHeads';
import { encodeText, normalizeForBge } from '../../../core/ml/embeddings';

export {
  getCachedLocalEmbedding, embedLocalText, isBgeOptedIn, setBgeOptIn, subscribeBgeState,
  terminateIdleBgeWorker, warmupBgeModel, type ModelLoadState
} from '../../../core/ml/embeddings';

export function createBgePredictor(id: string, rawHeads: unknown): SchedulePredictor {
  validateBgeHeads(rawHeads);
  const heads = rawHeads;
  return {
    id,
    engine: 'bge-small-int8-onnx-worker',
    async predict(title: string) {
      const norm = normalizeForBge(title);
      const embedding = norm ? await encodeText(norm) : new Float32Array(heads.dim);
      return scoreEmbedding(heads, embedding, id);
    }
  };
}
