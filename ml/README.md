# Local ML Training Notebooks

Offline training artifacts for the on-device Smart Schedule model (`src/features/smartSchedule/`). Nothing in this folder is bundled into the production web app or served by Vercel.

## `train_bge_heads_v3_colab.ipynb` (V3.2 Anchored Patch)

Keeps the proven **V2** weights as an anchor and sweeps `alpha * V2 + (1 - alpha) * patch` using a clean, balanced patch head trained on V2's measured blind spots (`work` precision, `health` habits/OTC care, `home` DIY repair, `travel` logistics, `finance` docs/subs, `study` research/coding, and `weekend` coverage).

### Colab specs & cost
- **Runtime:** Free Google Colab **CPU** (default, 2 vCPU, ~12.7 GB RAM, zero GPU quota used)
- **Estimated runtime:** ~2 to 3 minutes
- **Recurring cost:** $0 extra on Vercel, Supabase, Brevo, Hugging Face, and Gemini

### How to run
1. Open `train_bge_heads_v3_colab.ipynb` in [Google Colab](https://colab.research.google.com/) (File > Upload notebook).
2. Leave runtime on **CPU** and click **Runtime > Run all**.
3. Review the printed **alpha blend tables** against `alpha=1.00` (pure V2) on all 4 held-out sets (`GOLD_CATEGORY_EXAM`, `HARD_REMINDERS`, `GOLD_AMBIGUOUS`, and `GOLD_DAY_EXAM`).
4. Only ship `bge-small-heads-v3.2-candidate.json` if it strictly beats V2 without hurting precision or vague-blank rate.

### Datasets used (no scraping, permissive licenses only)
- **Microsoft MS-LaTTE** (`CDLA-Permissive-2.0`, pinned commit `78a8e8728e7ecc8173e69ab37ae0512f1cb8fa4a`)
- **O*NET 31.1 Task Statements** (`CC BY 4.0`, USDOL/ETA, capped at 300 rows)
- **`dipenbhuva/home-diy-repair-qa`** (`Apache-2.0`, `eval.jsonl` stripped into short home-repair tasks)
- **Targeted original blind-spot reminders** (zero overlap with all 4 held-out eval sets)

### Intentionally skipped
- `Finance-Agentic-AI/Personal-Finance-Data` (tabular CRM numbers, no reminder text)
- `Akhil-Theerthala/Personal-Finance-Queries` (105 MB long Reddit essays)
- `HWU64`, `MASSIVE`, `CLINC150`, `fitness-intent`, `movekit` (tested in V3.0/V3.1; hurt real-reminder accuracy or vague abstention)
- WikiHow (`CC-BY-NC-SA`), DSTC8 SGD (`CC BY-SA 4.0`), RepDB (`other`), gated HF repos (`HTTP 401`)
