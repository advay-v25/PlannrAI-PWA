# FIX PROMPT: Resolve travel time between adjacent anchors — clamp, merge, never split

Travel time (prompt 30) works in isolation but has no awareness of neighbouring anchors. Fix the collision behavior.

## Verified root cause

`src/lib/calendar/travel.ts` → `widenByTravel(start, end, before, after)` clamps only to midnight (`0` / `1440`). It never looks at the next or previous anchor. So with:

- Anchor A 09:00–10:00, `travel_after: 15` → occupies **09:00–10:15**
- Anchor B 10:10–11:00, `travel_before: 15` → occupies **09:55–11:00**

…the two travel-inclusive ranges **overlap (09:55–10:15)**, which causes three problems:
1. A's travel runs *into* anchor B's actual time (10:10–10:15).
2. `week-grid.tsx` lays anchors out on their travel-inclusive span, so the overlap makes the two anchors render as **split side-by-side columns** instead of a clean stack.
3. Two separate shaded travel bands are drawn over the same minutes.

## Required behavior

Travel between two anchors must resolve to **one contiguous protected interval**, never overlapping ranges, and anchors always win.

### The resolution rule

For each pair of adjacent anchors on a day (sorted by start time), let `gap = B.start − A.end`, `wantAfter = A.travel_after`, `wantBefore = B.travel_before`:

| Case | Condition | Result |
|---|---|---|
| **Merge** | `wantAfter + wantBefore >= gap` | The **entire gap** becomes one travel band. Assign it to A's effective `after` (= `gap`) and set B's effective `before` to **0**. One band, one owner, no overlap. |
| **Clamp** | only one side has travel and it exceeds the gap | Trim it to exactly `gap`. (A ends 10:00, `travel_after: 15`, B starts 10:10 → effective after = 10.) |
| **Independent** | `wantAfter + wantBefore < gap` | Keep both as-is. The free time between them stays schedulable — **do not merge or over-protect.** |
| **Touching** | `gap <= 0` (back-to-back or overlapping anchors) | Both travels collapse to **0**. The anchor is what matters. |

**Sliver rule:** if the leftover free time after an independent resolution is smaller than the minimum schedulable block (30 min), merge anyway — an unusable 5-minute island between two travel bands helps nobody. *(If the founders would rather keep travel strictly at its configured length, this is the one rule to drop — flag it in your report rather than silently choosing.)*

Also clamp the **first anchor's** `travel_before` so it cannot run earlier than the user's wake time, and the **last anchor's** `travel_after` so it cannot run past sleep start — trim rather than produce an invalid zone (midnight clamping already exists and stays).

## Implementation

1. **New day-level resolver in `src/lib/calendar/travel.ts`** — e.g. `resolveDayTravel(anchors, opts?)` taking the day's anchors (any shape already supported by the module's `TravelBlock` / commitment types) plus optional `wakeTime` / `sleepStart`, and returning each anchor's **effective** `{ before, after }` after clamping and merging. Pure function, fully unit-testable, no DB access. Keep `widenByTravel` as-is for the single-block case and build on it.
2. **Every consumer uses the resolved values, not the raw ones:**
   - `src/app/api/calendar/generate-today/route.ts` — commitment exclusion zones (~line 328) and the slot finder (~line 400, ~line 673).
   - `src/lib/calendar/ai/plan-week.ts` — `commitmentsByDay` zone construction (~line 1560–1570).
   - The coach's slot finders / quick-action zone math (grep `getCommitmentTravel`, `blockOccupiedRange`, `widenByTravel`).
   - Rendering: `src/components/calendar/week-grid.tsx` (`blockDisplayRange` path, ~line 636) and `src/components/calendar/block-inspector.tsx`.
3. **Zone hygiene:** wherever protected intervals are assembled, **merge overlapping intervals into a union** before use, so no two zones ever describe the same minutes. This is what stops double-shading and column splitting generally.
4. **Prompt text:** `generate-today` describes travel to the AI (~line 122). Update the wording so the model is told the *resolved* window, and keep the instruction that travel is untouchable.

## Non-negotiables

- Nothing schedulable — goal, flex, meal, buffer, or coach-moved block — may ever land inside a resolved travel window, on any path (Plan My Day, Plan Week, Optimize, all three coach quick actions, drag-and-drop validation).
- Travel never overlaps an anchor's own time.
- Two anchors must never render as side-by-side split columns purely because of travel.
- A merged band renders **once**, as one continuous shaded segment bridging the two anchors — not duplicated on both.

## Scope guard

Allowed: `src/lib/calendar/travel.ts`, `generate-today/route.ts`, `plan-week.ts`, coach slot-finder zone math, `week-grid.tsx`, `block-inspector.tsx`. No schema change (the columns exist), no UI/form changes in settings or onboarding, nothing unrelated. `npm run build` passes.

## Verification

Build these exact fixtures and assert:

1. **Merge:** A 09:00–10:00 (after 15) + B 10:20–11:00 (before 15), gap 20 → one continuous travel band 10:00–10:20; B's before = 0; nothing schedulable in the gap; anchors render stacked, not split.
2. **Clamp:** A 09:00–10:00 (after 15) + B 10:10–11:00 (before 0), gap 10 → travel exactly 10:00–10:10, never touching B.
3. **Independent:** A 09:00–10:00 (after 15) + B 12:00–13:00 (before 15), gap 120 → two separate bands, and the 90 free minutes between them **are** schedulable.
4. **Touching:** A 09:00–10:00 + B 10:00–11:00 → both travels resolve to 0, no band, no split columns.
5. **Sliver:** A ends 10:00 (after 15), B starts 10:35 (before 15) → per the sliver rule the gap merges; state in your report which behavior you shipped.
6. **Day edges:** first anchor's travel-before clamps at wake time; last anchor's travel-after clamps at sleep start; midnight clamping still works.
7. **Regression:** a lone anchor with travel behaves exactly as before; anchors with no travel produce byte-identical schedules to pre-change output.
8. Visual check in light and dark mode, week + day view: bands shaded once, contiguous with their anchor, no overlap artifacts at 5-minute sizes.
