# Smart Schedule (`src/features/smartSchedule/`)

Self-contained, plug-and-play module combining:
1. **Tier 1 — Date/time detection** reuses the reminder parser. Explicit dates take precedence and never require a model download.
2. **Tier 2 — Opt-in local categories**. Clear finance and study phrases use local rules. Other titles use the existing BGE-small worker after a 220 ms pause. Changing the title clears stale suggestions. Inferred days have a separate schedule button.
   - The model and tokenizer come from Hugging Face. The app serves the worker and ONNX runtime. CacheStorage is best effort. With storage disabled a reload may require a new download.
   - A download failure offers a manual retry. Low confidence is distinct from failure. Category predictions remain suggestions requiring user action.
3. **Tier 3 — Explicit Click-Only Gemini Fallback** (`POST /api/smart-schedule`).

## Active local model
The V2 bundle uses the trained V2 category weights with a 0.70 display threshold.
The weekday/weekend weights and 0.62 threshold remain identical to V1.
Both use the same normalized 384-dimensional CLS embedding. The JSON version
tracks the file format, which remains at 1. Only V2 is imported by the app.
See [training credits](models/NOTICE.txt).

## Swapping Models Later
- **New heads JSON:** save to `models/bge-small-heads-v3.json` and update `ACTIVE_MODEL` in `registry.ts`.
- **New ML engine:** implement `SchedulePredictor` in `engines/<newEngine>.ts` and update `ACTIVE_MODEL.load` in `registry.ts`.
- Runtime validation (`validateBgeHeads`) rejects wrong versions, mismatched dimensions, or `NaN` weights before activation.

## Integration Touchpoints (outside this folder)
1. `.github/quality/boundaries.mjs` — `features/reminders/RemindersPage.tsx -> features/smartSchedule/index`.
2. `tests/architecture.test.mjs` — `features/smartSchedule/index`.
3. `src/domain/reminders/types.ts` — optional `category?: ReminderCategory | null` on `ReminderItem`.
4. `src/domain/reminders/parseReminder.ts` — weekday, relative offset, and time-of-day word parsing.
5. `src/features/reminders/hooks/useReminders.ts` + `ReminderCard.tsx` + `RemindersPage.tsx` — store, display, and apply `category`.
6. `vercel.json` — `'wasm-unsafe-eval'` in `script-src` + Hugging Face/jsDelivr hosts in `connect-src`.
