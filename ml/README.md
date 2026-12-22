# Local ML Training Notebooks

Offline training artifacts for the on-device Smart Schedule model (`src/features/smartSchedule/`). Nothing in this folder is bundled into the production web app or served by Vercel.

## `train_bge_heads_v3_colab.ipynb` (V3.1 Ablation)

Runs 5 controlled experiments against the live `bge-small-heads-v2.json` on top of the exact frozen encoder used in the browser (`Xenova/bge-small-en-v1.5`, `onnx/model_int8.onnx`, pinned to revision `ea104dacec62c0de699686887e3f920caeb4f3e3`).

### Why V3.1 exists
The initial V3.0 blend mixed voice-assistant datasets (`HWU64`, `MASSIVE`, `fitness-intent`, `movekit`) with `class_weight="balanced"`, which dropped top-1 accuracy from `88.6%` (V2) to `73.6%` and vague-reminder abstention from `82.1%` to `35.7%`. V3.1 removes those voice-assistant datasets and tests `class_weight` and `CLINC150` one piece at a time against V2.

### Colab specs & cost
- **Runtime:** Free Google Colab **CPU** (default, 2 vCPU, ~12.7 GB RAM, zero GPU quota used)
- **Estimated runtime:** ~2 to 3 minutes
- **Recurring cost:** $0 extra on Vercel, Supabase, Brevo, Hugging Face, and Gemini

### How to run
1. Open `train_bge_heads_v3_colab.ipynb` in [Google Colab](https://colab.research.google.com/) (File > Upload notebook).
2. Leave runtime on **CPU** and click **Runtime > Run all**.
3. Review the printed **5-experiment ablation table vs. V2** (including `acc@0.70`, `prec@0.70`, and `vague_blank@0.70`).
4. Only ship `bge-small-heads-v3.1-candidate.json` if it beats V2 on all 3 gates (accuracy, precision, and vague-blank rate).

### Datasets used (no scraping, permissive licenses only)
- **Microsoft MS-LaTTE** (`CDLA-Permissive-2.0`, pinned commit `78a8e8728e7ecc8173e69ab37ae0512f1cb8fa4a`)
- **O*NET 31.1 Task Statements** (`CC BY 4.0`, USDOL/ETA, capped at 300 rows)
- **CLINC150 (`clinc/oos-eval`)** (`CC-BY-3.0`, ablated separately; 250 OOS rows held out for rejection testing)
- **Original curated reminders** (zero overlap with the frozen Gold Exam Set)

### Intentionally excluded
- `HWU64`, `MASSIVE`, `fitness-intent`, and `movekit` (tested in V3.0; degraded accuracy and abstention on real reminders)
- WikiHow (`CC-BY-NC-SA`), DSTC8 SGD (`CC BY-SA 4.0`), RepDB (`other`), gated HF repos (`HTTP 401`)
