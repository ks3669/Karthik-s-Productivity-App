# Smart Schedule (`src/features/smartSchedule/`)

Self-contained, plug-and-play module combining:
1. **Tier 1 — Date/time detection** reuses the reminder parser. Explicit dates take precedence and never require a model download.
2. **Tier 2 — Opt-in local categories** use the BGE-small worker after a 220 ms pause. Changing the title clears stale suggestions. Inferred days have a separate schedule button.
   - The app serves the worker, ONNX runtime and a zipped copy of the model that `build/zippedModel.ts` makes during the build. The tokenizer, and the full model if the zipped copy fails, come from Hugging Face. CacheStorage is best effort. With storage disabled a reload may require a new download.
   - A download failure offers a manual retry. Low confidence is distinct from failure. New reminders show optional suggestions. The one-time local sweep can categorize existing reminders. Uncertain items stay uncategorized.

## Active local model
V4 category weights with a 0.70 display threshold. V4 repeats the V2 training
recipe and adds 869 varied synthetic reminders (`models/training/v4-examples.json`),
which carry half of each category's weight. V3 was tested, scored worse than V2 and
never shipped. V2 stays here for rollback: point `ACTIVE_MODEL` at it.

| At 0.70 | V2 right / wrong / blank | V4 right / wrong / blank |
|---|---|---|
| 560 synthetic reminders | 431 / 27 / 102 | 477 / 17 / 66 |
| 114 real to-dos (public Trello corpus, labelled by hand) | 81 / 7 / 26 | 86 / 5 / 23 |

On 118 vague titles both versions guess 34 times. Without the training examples that
closely resemble a test title, the synthetic result is 462 / 19 / 79.

The weekday/weekend weights and 0.62 threshold remain identical to V1.
Both use the same normalized 384-dimensional CLS embedding. The JSON version
tracks the file format, which remains at 1. Only V4 is imported by the app.
See [training credits](models/NOTICE.txt).

## Swapping Models Later
- **New heads JSON:** save to `models/bge-small-heads-v5.json` and update `ACTIVE_MODEL` in `registry.ts`.
- **New ML engine:** implement `SchedulePredictor` in `engines/<newEngine>.ts` and update `ACTIVE_MODEL.load` in `registry.ts`.
- Runtime validation (`validateBgeHeads`) rejects wrong versions, mismatched dimensions, or `NaN` weights before activation.

## Integration Touchpoints (outside this folder)
1. `.github/quality/boundaries.mjs` — `features/reminders/RemindersPage.tsx -> features/smartSchedule/index`.
2. `tests/architecture.test.mjs` — `features/smartSchedule/index`.
3. `src/domain/reminders/types.ts` — optional `category?: ReminderCategory | null` on `ReminderItem`.
4. `src/domain/reminders/parseReminder.ts` — weekday, relative offset, and time-of-day word parsing.
5. `src/features/reminders/hooks/useReminders.ts` + `ReminderCard.tsx` + `RemindersPage.tsx` — store, display, and apply `category`.
6. `vercel.json` — `'wasm-unsafe-eval'` in `script-src` + Hugging Face/jsDelivr hosts in `connect-src`.
