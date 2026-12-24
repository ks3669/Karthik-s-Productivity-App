import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = 'https://github.com/ks3669/Karthik-s-Productivity-App/releases/download/search-model-1';
// The fingerprints of the files that were tested. Change them together with MODEL in reader.mjs.
const FILES = {
  'model.onnx': '4736710454ce2a88cebd0aeff062664eb9c549cf52d66665c78df0537675e58e',
  'model.data': 'feb1cb0886c0fdc1b43127167294e95ee57753657639785a0ad0f56a15d99e85',
  'tokenizer.json': 'f17212c38517cfedc9306b57eeffbaf58c4976fcb42e5a87b405f36a7b9a9eb2'
};
const TRIES = 3;

/**
 * Downloads the search model during a release, before Vercel packs the function around it.
 * Throws when a file is not exactly the tested one, so that such a release never goes live.
 */
export async function getModel(folder, files = FILES) {
  mkdirSync(folder, { recursive: true });
  await Promise.all(Object.entries(files).map(async ([name, expected]) => {
    const path = join(folder, name);
    const isRight = (bytes) => createHash('sha256').update(bytes).digest('hex') === expected;
    if (existsSync(path) && isRight(readFileSync(path))) return;
    for (let tries = 1; ; tries++) {
      try {
        const answer = await fetch(`${SOURCE}/${name}`, { signal: AbortSignal.timeout(120_000) });
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
        const bytes = Buffer.from(await answer.arrayBuffer());
        if (!isRight(bytes)) throw new Error('not the tested file');
        writeFileSync(path, bytes);
        return;
      } catch (error) {
        if (tries === TRIES) throw new Error(`Could not get ${name} of the search model: ${error.message}`, { cause: error });
      }
    }
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await getModel(fileURLToPath(new URL('./model', import.meta.url)));
  console.log('The search model is in place.');
}
