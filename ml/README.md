# Local ML Training Notebooks

Offline training artifacts for the on-device Smart Schedule model (`src/features/smartSchedule/`). Nothing in this folder is bundled into the production web app or served by Vercel.

## `train_bge_heads_v3_colab.ipynb`

Trains a calibrated `bge-small-heads-v3.json` (~35 KB) on top of the exact frozen encoder used in the browser (`Xenova/bge-small-en-v1.5`, `onnx/model_int8.onnx`, pinned to revision `ea104dacec62c0de699686887e3f920caeb4f3e3`).

### Colab specs & cost
- **Runtime:** Free Google Colab **CPU** (default, 2 vCPU, ~12.7 GB RAM, zero GPU quota used)
- **Estimated runtime:** ~3 to 6 minutes
- **Recurring cost:** $0 extra on Vercel, Supabase, Brevo, Hugging Face, and Gemini

### How to run
1. Open `train_bge_heads_v3_colab.ipynb` in [Google Colab](https://colab.research.google.com/) (File > Upload notebook).
2. Leave runtime on **CPU** and click **Runtime > Run all**.
3. Review the printed **V2 vs. V3** scoreboard on the held-out Gold Exam Set.
4. Only if V3 beats V2, save the downloaded `bge-small-heads-v3.json` into `src/features/smartSchedule/models/`, update `src/features/smartSchedule/models/NOTICE.txt` with all dataset licenses used, and switch `ACTIVE_MODEL` in `src/features/smartSchedule/registry.ts` in a normal PR.

### Datasets used (no scraping, permissive licenses only)
- **Microsoft MS-LaTTE** (`CDLA-Permissive-2.0`, pinned commit `78a8e8728e7ecc8173e69ab37ae0512f1cb8fa4a`)
- **O*NET 31.1 Task Statements** (`CC BY 4.0`, USDOL/ETA, capped at 300 rows so `work` does not overwhelm personal tasks)
- **CLINC150 (`clinc/oos-eval`)** (`CC-BY-3.0`, question-like phrasing filtered out; 250 OOS rows used for rejection testing)
- **Amazon MASSIVE v1.1 (`en-US.jsonl`)** (`CC-BY-4.0`, streamed from official S3 tarball, home/errands/travel task utterances)
- **HWU64 (`xliuhw/NLU-Evaluation-Data`)** (`CC BY 4.0`, task-like home/list/transport utterances, deduped against MASSIVE)
- **harshmakwana/fitness-intent** (`MIT`, health/fitness/nutrition utterances)
- **movekit/exercise-database** (`CC BY 4.0`, sampled exercise names formatted into short workout reminders)
- **Optional:** PolyAI Banking77 (`CC-BY-4.0`, disabled by default via `USE_BANKING77 = False`)
- **Intentionally skipped:** WikiHow (`CC-BY-NC-SA`), DSTC8 SGD (`CC BY-SA 4.0`), RepDB (`other`), gated HF repos (`HTTP 401`)
