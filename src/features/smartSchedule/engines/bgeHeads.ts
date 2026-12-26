import type { ReminderCategory } from '../../../domain/reminders/types';
import type {
  BgeHeadsArtifact,
  DayTypeSlot,
  DenseHeadArtifact,
  HeadPrediction,
  LocalSchedulePrediction
} from '../types';

const SUPPORTED_VERSION = 1;
const EXPECTED_CATEGORIES: readonly ReminderCategory[] = [
  'work',
  'home',
  'errands',
  'finance',
  'health',
  'study',
  'travel'
];
const EXPECTED_DAYS: readonly DayTypeSlot[] = ['weekday', 'weekend'];

function isValidDenseHead(
  head: unknown,
  expectedClasses: readonly string[],
  dim: number
): head is DenseHeadArtifact {
  if (!head || typeof head !== 'object') return false;
  const h = head as Partial<DenseHeadArtifact>;
  if (!Array.isArray(h.classes) || h.classes.length !== expectedClasses.length) return false;
  for (let i = 0; i < expectedClasses.length; i++) {
    if (h.classes[i] !== expectedClasses[i]) return false;
  }
  if (!Array.isArray(h.bias) || h.bias.length !== expectedClasses.length) return false;
  if (h.bias.some((v) => typeof v !== 'number' || !Number.isFinite(v))) return false;
  if (typeof h.threshold !== 'number' || !Number.isFinite(h.threshold)) return false;
  if (!Array.isArray(h.weights) || h.weights.length !== expectedClasses.length) return false;
  for (let c = 0; c < h.weights.length; c++) {
    const row = h.weights[c];
    if (!Array.isArray(row) || row.length !== dim) return false;
    if (row.some((v) => typeof v !== 'number' || !Number.isFinite(v))) return false;
  }
  return true;
}

/**
 * Runtime contract guard: validates a swapped BGE heads JSON file before activation.
 * Throws descriptive errors on bad versions, wrong dimensions, or NaN weights.
 */
export function validateBgeHeads(raw: unknown): asserts raw is BgeHeadsArtifact {
  if (!raw || typeof raw !== 'object') {
    throw new Error('BGE heads artifact must be a JSON object.');
  }
  const a = raw as Partial<BgeHeadsArtifact>;
  if (a.version !== SUPPORTED_VERSION) {
    throw new Error(`Unsupported BGE heads version: ${String(a.version)} (expected ${SUPPORTED_VERSION}).`);
  }
  if (typeof a.dim !== 'number' || !Number.isInteger(a.dim) || a.dim <= 0) {
    throw new Error(`Invalid BGE embedding dimension: ${String(a.dim)}.`);
  }
  if (!a.heads || typeof a.heads !== 'object') {
    throw new Error('BGE heads artifact is missing heads.');
  }
  if (!isValidDenseHead(a.heads.category, EXPECTED_CATEGORIES, a.dim)) {
    throw new Error('BGE heads artifact has invalid category head.');
  }
  if (!isValidDenseHead(a.heads.day, EXPECTED_DAYS, a.dim)) {
    throw new Error('BGE heads artifact has invalid day head.');
  }
}

function softmax(logits: number[]): number[] {
  let maxVal = -Infinity;
  for (const value of logits) {
    if (value > maxVal) maxVal = value;
  }
  const exps = logits.map(value => Math.exp(value - maxVal));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map(value => value / sum);
}

function coordinate(vec: ArrayLike<number>, index: number): number {
  const value = vec[index];
  if (value === undefined) throw new Error('Missing embedding coordinate.');
  return value;
}

export function l2Normalize(vec: ArrayLike<number>): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const value = coordinate(vec, i);
    sumSq += value * value;
  }
  const inv = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = coordinate(vec, i) * inv;
  }
  return out;
}

function scoreDenseHead<C extends string>(
  head: DenseHeadArtifact<C>,
  embedding: ArrayLike<number>
): HeadPrediction<C> {
  const logits = head.classes.map((_, index) => {
    const weights = head.weights[index];
    const bias = head.bias[index];
    if (!weights || bias === undefined) throw new Error('Missing BGE class weights or bias.');
    let acc = bias;
    for (const [i, weight] of weights.entries()) {
      acc += weight * coordinate(embedding, i);
    }
    return acc;
  });
  const probs = softmax(logits);
  const probabilities = {} as Record<C, number>;
  let label: C | undefined;
  let confidence = 0;
  for (const [i, name] of head.classes.entries()) {
    const value = coordinate(probs, i);
    probabilities[name] = value;
    if (label === undefined || value > confidence) {
      label = name;
      confidence = value;
    }
  }
  if (label === undefined) throw new Error('No BGE classes to score.');
  return { label, confidence, probabilities, confident: confidence >= head.threshold };
}

/** Matches Python's norm_text() used when training the BGE-small heads. */
export { normalizeForBge } from '../../../core/ml/embeddings';

export function scoreEmbedding(
  heads: BgeHeadsArtifact,
  embedding: ArrayLike<number>,
  modelId?: string
): LocalSchedulePrediction {
  if (embedding.length !== heads.dim) {
    throw new Error(`Expected embedding dim ${heads.dim}, received ${embedding.length}.`);
  }
  const vec = heads.normalize ? l2Normalize(embedding) : embedding;
  const category = scoreDenseHead(heads.heads.category, vec);
  const day = scoreDenseHead(heads.heads.day, vec);
  return {
    ...(modelId ? { modelId } : {}),
    category,
    day,
    isConfident: category.confident || day.confident
  };
}
