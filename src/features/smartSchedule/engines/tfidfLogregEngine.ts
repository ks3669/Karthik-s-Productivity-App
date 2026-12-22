import type {
  DayTypeSlot,
  HeadPrediction,
  LocalSchedulePrediction,
  LocationSlot,
  ModelHead,
  SchedulePredictor,
  SmartScheduleModel,
  TimeOfDaySlot
} from '../types';

const TOKEN_RE = /\p{L}\p{L}+|\p{N}\p{N}+|\w\w+/gu;
const SUPPORTED_VERSION = 1;
const EXPECTED_TOD3: readonly TimeOfDaySlot[] = ['morning', 'afternoon', 'evening'];
const EXPECTED_DAY: readonly DayTypeSlot[] = ['weekday', 'weekend'];
const EXPECTED_LOC: readonly LocationSlot[] = ['home', 'work', 'public'];

interface CompiledHead<C extends string> {
  classes: C[];
  bias: number[];
  weights: Map<number, number[]>;
}

export interface CompiledTfidfModel {
  wordMap: Map<string, readonly [number, number]>;
  charMap: Map<string, readonly [number, number]>;
  tod3: CompiledHead<TimeOfDaySlot>;
  day: CompiledHead<DayTypeSlot>;
  loc: CompiledHead<LocationSlot>;
  thresholds: {
    tod3: number;
    day: number;
    loc: number;
  };
}

/** Matches Python's normalize_title() in ~/productivity-ml/benchmark_scheduler.py. */
export function normalizeTaskTitle(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b\d+\b/g, ' num ')
    .replace(/[^a-z0-9'\-\s&/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidHead(head: unknown, expectedClasses: readonly string[]): head is ModelHead {
  if (!head || typeof head !== 'object') return false;
  const h = head as Partial<ModelHead>;
  if (!Array.isArray(h.classes) || h.classes.length !== expectedClasses.length) return false;
  for (let i = 0; i < expectedClasses.length; i++) {
    if (h.classes[i] !== expectedClasses[i]) return false;
  }
  if (!Array.isArray(h.bias) || h.bias.length !== expectedClasses.length) return false;
  if (h.bias.some((v) => typeof v !== 'number' || !Number.isFinite(v))) return false;
  if (!Array.isArray(h.weights)) return false;
  for (let i = 0; i < h.weights.length; i++) {
    const row = h.weights[i];
    if (!Array.isArray(row) || row.length !== expectedClasses.length + 1) return false;
    if (row.some((v) => typeof v !== 'number' || !Number.isFinite(v))) return false;
  }
  return true;
}

/**
 * Runtime contract guard: validates a newly swapped JSON model before activation.
 * Throws a descriptive error on incompatible/corrupted artifacts so registry.ts can
 * safely degrade to the Gemini "Ask AI" fallback instead of crashing the UI.
 */
export function validateTfidfModel(raw: unknown): asserts raw is SmartScheduleModel {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Smart schedule model must be a JSON object.');
  }
  const m = raw as Partial<SmartScheduleModel>;
  if (m.version !== SUPPORTED_VERSION) {
    throw new Error(
      `Unsupported TF-IDF model version: ${String(m.version)} (expected ${SUPPORTED_VERSION}).`
    );
  }
  if (!Array.isArray(m.wordFeatures) || !Array.isArray(m.charFeatures)) {
    throw new Error('Smart schedule model is missing wordFeatures or charFeatures.');
  }
  if (!m.heads || typeof m.heads !== 'object') {
    throw new Error('Smart schedule model is missing heads.');
  }
  if (!isValidHead(m.heads.tod3, EXPECTED_TOD3)) {
    throw new Error('Smart schedule model has invalid tod3 head.');
  }
  if (!isValidHead(m.heads.day, EXPECTED_DAY)) {
    throw new Error('Smart schedule model has invalid day head.');
  }
  if (!isValidHead(m.heads.loc, EXPECTED_LOC)) {
    throw new Error('Smart schedule model has invalid loc head.');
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

function compileHead<C extends string>(head: ModelHead<C>): CompiledHead<C> {
  const weights = new Map<number, number[]>();
  for (let i = 0; i < head.weights.length; i++) {
    const row = head.weights[i];
    weights.set(row[0], row.slice(1));
  }
  return {
    classes: head.classes,
    bias: head.bias,
    weights
  };
}

export function compileModel(raw: unknown): CompiledTfidfModel {
  validateTfidfModel(raw);

  const wordMap = new Map<string, readonly [number, number]>();
  for (let i = 0; i < raw.wordFeatures.length; i++) {
    const [term, idf, fid] = raw.wordFeatures[i];
    wordMap.set(term, [idf, fid]);
  }
  const charMap = new Map<string, readonly [number, number]>();
  for (let i = 0; i < raw.charFeatures.length; i++) {
    const [ngram, idf, fid] = raw.charFeatures[i];
    charMap.set(ngram, [idf, fid]);
  }
  return {
    wordMap,
    charMap,
    tod3: compileHead(raw.heads.tod3),
    day: compileHead(raw.heads.day),
    loc: compileHead(raw.heads.loc),
    thresholds: {
      tod3: raw.recommendedThresholds?.tod3_suggest ?? 0.48,
      day: raw.recommendedThresholds?.day_suggest ?? 0.6,
      loc: raw.recommendedThresholds?.loc_suggest ?? 0.55
    }
  };
}

function scoreBlock(
  counts: Map<string, number>,
  vocab: Map<string, readonly [number, number]>,
  outFeatures: Map<number, number>
): void {
  const entries: Array<readonly [number, number]> = [];
  let sumSq = 0;
  for (const [term, count] of counts) {
    const meta = vocab.get(term);
    if (!meta) continue;
    const [idf, fid] = meta;
    const val = (1 + Math.log(count)) * idf;
    entries.push([fid, val]);
    sumSq += val * val;
  }
  if (sumSq <= 0) return;
  const invNorm = 1 / Math.sqrt(sumSq);
  for (let i = 0; i < entries.length; i++) {
    const [fid, val] = entries[i];
    outFeatures.set(fid, val * invNorm);
  }
}

function evalHead<C extends string>(
  head: CompiledHead<C>,
  features: Map<number, number>,
  threshold: number
): HeadPrediction<C> {
  const logits = head.bias.slice();
  for (const [fid, fv] of features) {
    const row = head.weights.get(fid);
    if (!row) continue;
    for (let c = 0; c < logits.length; c++) {
      logits[c] += fv * row[c];
    }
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
    confident: confidence >= threshold
  };
}

export function predictWithCompiledModel(
  model: CompiledTfidfModel,
  title: string,
  modelId?: string
): LocalSchedulePrediction {
  const norm = normalizeTaskTitle(title);
  const features = new Map<number, number>();

  if (norm) {
    const tokens = norm.match(TOKEN_RE) ?? [];
    const wordCounts = new Map<string, number>();
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      wordCounts.set(tok, (wordCounts.get(tok) ?? 0) + 1);
      if (i < tokens.length - 1) {
        const bg = `${tok} ${tokens[i + 1]}`;
        wordCounts.set(bg, (wordCounts.get(bg) ?? 0) + 1);
      }
    }

    const charCounts = new Map<string, number>();
    const words = norm.split(' ');
    for (let w = 0; w < words.length; w++) {
      const padded = ` ${words[w]} `;
      const len = padded.length;
      for (let n = 3; n <= 5; n++) {
        if (len < n) continue;
        for (let i = 0; i <= len - n; i++) {
          const g = padded.slice(i, i + n);
          charCounts.set(g, (charCounts.get(g) ?? 0) + 1);
        }
      }
    }

    scoreBlock(wordCounts, model.wordMap, features);
    scoreBlock(charCounts, model.charMap, features);
  }

  const tod3 = evalHead(model.tod3, features, model.thresholds.tod3);
  const day = evalHead(model.day, features, model.thresholds.day);
  const loc = evalHead(model.loc, features, model.thresholds.loc);

  return {
    ...(modelId ? { modelId } : {}),
    tod3,
    day,
    loc,
    isConfident: tod3.confident || day.confident
  };
}

export function createTfidfLogregPredictor(
  id: string,
  rawModel: unknown
): SchedulePredictor {
  const compiled = compileModel(rawModel);
  return {
    id,
    engine: 'tfidf-soft-logreg-v1',
    predict(title: string) {
      return predictWithCompiledModel(compiled, title, id);
    }
  };
}
