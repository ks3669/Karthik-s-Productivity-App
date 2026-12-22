# Smart Schedule (`src/features/smartSchedule/`)

Self-contained, plug-and-play module combining:
1. **Tier 1 — Deterministic Date/Time Detection** (reusing `src/domain/reminders/parseReminder.ts`: `"by 10pm"`, `"tomorrow"`, `"next Friday"`, `"in 2 hours"`, `"tonight"` — 100% accurate, `$0`).
2. **Tier 2 — Opt-in On-Device `BGE-small-en-v1.5` WebWorker** (`32.2 MB` int8 cached permanently in browser CacheStorage from Hugging Face CDN; `0 MB` Vercel bandwidth; zero user text leaves the device).
   - **Category head** (7 classes: `work`, `home`, `errands`, `finance`, `health`, `study`, `travel`) — **86.7% overall / 90.3% at ≥ 0.70**.
   - **Day head** (`weekday` / `weekend`) — **82.1% overall / 91.5% human agreement**.
3. **Tier 3 — Explicit Click-Only Gemini Fallback** (`POST /api/smart-schedule`).

## Swapping Models Later
- **New heads JSON:** save to `models/bge-small-heads-v2.json` and update `ACTIVE_MODEL` in `registry.ts`.
- **New ML engine:** implement `SchedulePredictor` in `engines/<newEngine>.ts` and update `ACTIVE_MODEL.load` in `registry.ts`.
- Runtime validation (`validateBgeHeads`) rejects wrong versions, mismatched dimensions, or `NaN` weights before activation.

## Integration Touchpoints (outside this folder)
1. `.github/quality/boundaries.mjs` — `features/reminders/RemindersPage.tsx -> features/smartSchedule/index`.
2. `tests/architecture.test.mjs` — `features/smartSchedule/index`.
3. `src/domain/reminders/types.ts` — optional `category?: ReminderCategory | null` on `ReminderItem`.
4. `src/domain/reminders/parseReminder.ts` — weekday, relative offset, and time-of-day word parsing.
5. `src/features/reminders/hooks/useReminders.ts` + `ReminderCard.tsx` + `RemindersPage.tsx` — store, display, and apply `category`.
6. `vercel.json` — `'wasm-unsafe-eval'` in `script-src` + Hugging Face/jsDelivr hosts in `connect-src`.
