import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

// Always fetch public quantized model weights from Hugging Face CDN and cache permanently in browser CacheStorage.
// Zero user reminder text ever leaves the device.
env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'Xenova/bge-small-en-v1.5';

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

function getExtractor(onProgress: (pct: number) => void): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', MODEL_ID, {
      dtype: 'q8',
      progress_callback: (info: { status?: string; progress?: number }) => {
        if (typeof info?.progress === 'number' && Number.isFinite(info.progress)) {
          onProgress(Math.max(0, Math.min(100, Math.round(info.progress))));
        }
      }
    }).catch((err: unknown) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

self.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as { id?: number; type?: string; text?: string };
  if (!msg || typeof msg.id !== 'number') return;

  const { id, type, text } = msg;

  if (type === 'warmup') {
    void getExtractor((pct) => {
      self.postMessage({ type: 'progress', pct });
    })
      .then(() => {
        self.postMessage({ id, type: 'ready' });
      })
      .catch((err: unknown) => {
        self.postMessage({
          id,
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to load model'
        });
      });
    return;
  }

  if (type === 'embed' && typeof text === 'string') {
    void getExtractor((pct) => {
      self.postMessage({ type: 'progress', pct });
    })
      .then(async (extractor) => {
        const output = await extractor(text, { pooling: 'cls', normalize: true });
        const vec = Array.from(output.data as Float32Array);
        self.postMessage({ id, type: 'embedding', embedding: vec });
      })
      .catch((err: unknown) => {
        self.postMessage({
          id,
          type: 'error',
          message: err instanceof Error ? err.message : 'Inference failed'
        });
      });
  }
});
