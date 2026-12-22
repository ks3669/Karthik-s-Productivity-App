# Smart Schedule (`src/features/smartSchedule/`)

Self-contained feature combining an on-device MS-LaTTE classifier with an explicit Gemini fallback.

## Files
- `model.json` — Exported Top-3500 soft-label TF-IDF model (`~92 KB` gzipped, lazy-loaded only when typing a reminder).
- `scorer.ts` — Pure TypeScript block-L2 TF-IDF + softmax inference (`< 0.1 ms` per task, `$0` cost).
- `scheduleMapper.ts` — Maps `{ dayType, timeOfDay }` to a concrete `{ date, time, repeat: 'none' }`.
- `aiFallback.ts` — Calls `POST /api/smart-schedule` **only** when a user clicks **Ask AI**.
- `useSmartSchedule.ts` — Debounced hook with request cancellation and dismiss state.
- `SmartScheduleChip.tsx` + `smartSchedule.css` — Drop-in UI chip below the reminder composer.
- `smartSchedule.test.ts` — Unit, model-parity, UI, and backend fallback tests.

## Backend Files
- `api/smart-schedule.js` — Protected Vercel POST endpoint (auth check, CSRF origin check, 24h LRU cache, 20 calls/15m limit).
- `local-notifier/smartSchedule.mjs` — Structured JSON prompt reusing `sharedLlmClient` (Gemini -> OpenAI -> Ollama).

## Integration Touchpoints (outside this folder)
1. `.github/quality/boundaries.mjs` — 1 contract line (`features/reminders/RemindersPage.tsx -> features/smartSchedule/index`).
2. `tests/architecture.test.mjs` — 1 shared contract entry (`features/smartSchedule/index`).
3. `src/features/reminders/RemindersPage.tsx` — Renders `<SmartScheduleChip />` below `.reminder-composer`.

## Retraining / Removal
- Offline ML lab lives at `~/productivity-ml/` (`export_scheduler.py` regenerates `smart_scheduler_model.json`).
- To disable or remove this feature: delete `src/features/smartSchedule/`, `api/smart-schedule.js`, `local-notifier/smartSchedule.mjs`, and revert the 2 touchpoints above.
