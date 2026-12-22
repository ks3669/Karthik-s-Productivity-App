# Smart Schedule (`src/features/smartSchedule/`)

Self-contained, plug-and-play module combining an on-device ML scheduler with an explicit Gemini fallback.

## Architecture (Model-Agnostic)
```
SmartScheduleChip.tsx / useSmartSchedule.ts
                  │
                  ▼  (calls ONLY SchedulePredictor contract)
             registry.ts   <── 1-line switchboard for the active model
                  │
                  ├── engines/tfidfLogregEngine.ts  (validates + compiles JSON)
                  └── models/ms-latte-v1.json       (versioned weight artifact)
```

## How to Swap in a New Model (Zero Ripple Across the App)

### Option A — Retrained TF-IDF Soft-LogReg model (30 seconds)
1. Save the exported JSON to `src/features/smartSchedule/models/ms-latte-v2.json`.
2. Update `ACTIVE_MODEL` in `registry.ts` (the `id` and `import(...)` path).
3. Run `npm test && npm run build`.
   - Runtime validation (`validateTfidfModel`) catches bad versions, missing heads, or `NaN` weights and degrades safely to the **Ask AI** fallback instead of crashing Reminders.

### Option B — Completely different ML algorithm (e.g. MLP, tree, embeddings)
1. Create `src/features/smartSchedule/engines/<newEngine>.ts` implementing `SchedulePredictor` (`{ id, engine, predict(title) }`).
2. Point `ACTIVE_MODEL.load` in `registry.ts` to it.
3. `useSmartSchedule.ts`, `SmartScheduleChip.tsx`, `RemindersPage.tsx`, `api/smart-schedule.js`, and all tests outside this folder stay **100% untouched**.

## Files
- `types.ts` — Generic `SchedulePredictor` contract & prediction types.
- `registry.ts` — Single switchboard for loading/overriding the active local model.
- `engines/tfidfLogregEngine.ts` — Runtime validator + pure-TS TF-IDF softmax engine (`< 0.1 ms`).
- `models/ms-latte-v1.json` — MS-LaTTE Top-3500 artifact (`~96 KB` gzipped lazy chunk).
- `scheduleMapper.ts` — Maps `{ dayType, timeOfDay }` → concrete `{ date, time, repeat: 'none' }`.
- `aiFallback.ts` — Explicit click-only call to `POST /api/smart-schedule`.
- `useSmartSchedule.ts` — Debounced hook with request cancellation and dismiss state.
- `SmartScheduleChip.tsx` + `smartSchedule.css` — Drop-in UI pill adapting to all themes.
- `smartSchedule.test.ts` — Unit, parity, model-swap, corrupt-model safety, and backend fallback tests.

## Backend Files
- `api/smart-schedule.js` — Protected Vercel POST endpoint (auth check, CSRF origin check, 24h LRU cache, 20 calls/15m limit).
- `local-notifier/smartSchedule.mjs` — Structured JSON prompt reusing `sharedLlmClient` (Gemini → OpenAI → Ollama).

## Integration Touchpoints (outside this folder)
1. `.github/quality/boundaries.mjs` — 1 contract line (`features/reminders/RemindersPage.tsx -> features/smartSchedule/index`).
2. `tests/architecture.test.mjs` — 1 shared contract entry (`features/smartSchedule/index`).
3. `src/features/reminders/RemindersPage.tsx` — Renders `<SmartScheduleChip />` below `.reminder-composer`.

## Retraining / Removal
- Offline ML lab lives at `~/productivity-ml/` (`export_scheduler.py` regenerates the JSON).
- To disable or remove this feature: delete `src/features/smartSchedule/`, `api/smart-schedule.js`, `local-notifier/smartSchedule.mjs`, and revert the 3 touchpoints above.
