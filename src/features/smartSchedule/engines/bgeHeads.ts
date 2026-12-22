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
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const exps = new Array<number>(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - maxVal);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < exps.length; i++) {
    exps[i] /= sum;
  }
  return exps;
}

export function l2Normalize(vec: ArrayLike<number>): Float32Array {
  const out = new Float32Array(vec.length);
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const inv = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 1;
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] * inv;
  }
  return out;
}

function scoreDenseHead<C extends string>(
  head: DenseHeadArtifact<C>,
  embedding: ArrayLike<number>
): HeadPrediction<C> {
  const logits = new Array<number>(head.classes.length);
  for (let c = 0; c < head.classes.length; c++) {
    const w = head.weights[c];
    let acc = head.bias[c];
    for (let i = 0; i < w.length; i++) {
      acc += w[i] * embedding[i];
    }
    logits[c] = acc;
  }
  const probs = softmax(logits);
  let bestIdx = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[bestIdx]) bestIdx = i;
  }
  const probabilities = {} as Record<C, number>;
  for (let i = 0; i < head.classes.length; i++) {
    probabilities[head.classes[i]] = probs[i];
  }
  const confidence = probs[bestIdx];
  return {
    label: head.classes[bestIdx],
    confidence,
    probabilities,
    confident: confidence >= head.threshold
  };
}

/** Matches Python's norm_text() used when training the BGE-small heads. */
export function normalizeForBge(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b\d+\b/g, ' num ')
    .replace(/[^a-z0-9'\-\s&/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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
