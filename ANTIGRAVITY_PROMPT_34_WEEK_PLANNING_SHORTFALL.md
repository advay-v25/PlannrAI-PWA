# FIX PROMPT: Week planning leaves goals unfilled — surface the reason, then fix the two proven causes

Plan Week still reports goals short in Gap Analysis. The planner already *knows* why each goal failed, but throws that information away, so every investigation is guesswork. Fix the diagnostics first, then the two provable bugs.

## Part 1 — Surface the rejection reasons (do this first)

`src/lib/calendar/ai/plan-week.ts` already records, for every goal and every day, the exact rule that blocked placement:

```
const reject = (goalId: string, dateStr: string, reason: string): void => { ... }
```
with a `rejections` map and a comment stating "a rejection with no reason is itself a bug — `reject()` is the only way out of the loop." There is also a `[PlanWeek] allocation:` log for importance-based capping.

None of it reaches the caller. `unscheduled_minutes[goal.title]` (~line 2805) carries only a number, and `src/components/calendar/plan-week-modal.tsx` renders just "Xm unfilled".

**Change:** return the aggregated rejection data alongside `unscheduled_minutes` — for each short goal, the top 1–2 reasons with counts (e.g. `Sports: 240m unfilled — "no window fits 120min unsplit" ×5, "day cap reached" ×2`). Render that reason under each line in the Gap Analysis panel, in smaller muted text. This makes every future shortfall self-explaining instead of requiring a code read.

Keep the panel's existing look; do not redesign it.

## Part 2 — Capacity ignores travel time (proven bug)

`src/lib/scheduling/capacity.ts` → `computeWeekCapacity()` computes committed time as:

```
const dur = Math.max(0, toMins(c.end_time) - toMins(c.start_time));
```

`CapacityCommitmentInput` has no travel fields at all, and there is **no reference to travel anywhere in the file**. Since prompt 30 added `travel_time_before` / `travel_time_after`, and prompt 32 made those minutes fully protected, capacity now **overstates** schedulable time by the full weekly travel total. The file's own header says "Anything that asks a user to cut a target has to be standing on an honest number" — it currently isn't.

**Fix:** include resolved travel in `commitmentMins`. Reuse the day-level resolver from `src/lib/calendar/travel.ts` (`resolvedAnchorRanges` / the prompt-32 merge-and-clamp logic) so merged and clamped travel is counted once, not double-counted where two anchors share a band. Add the travel fields to `CapacityCommitmentInput` and pass them from every call site.

## Part 3 — Verify the rationing path isn't silently starving goals

`plan-week.ts` (~line 2179) computes:

```
const weeklyCapacityMins = Math.round((ctx.capacity?.weekly_available_hours || 0) * 60);
```
and feeds it to `allocateDayShares()`, which — whenever `totalNeed > weeklyCapacity` — caps every goal to a `MIN_BLOCK_MINS` (15) floor plus an importance-ranked share. Low-importance goals can legitimately be cut to **15 minutes for the entire week** and then reported as "unfilled".

That is intended behaviour for a genuinely over-subscribed week, but two things must be true and are currently unverified:

1. **It must not fire on a week that actually fits.** Log `describeCapacity()` output plus `targetedMins` vs `availableMins` on every Plan Week run, and confirm with the founders' real profile whether rationing is firing.
2. **When it does fire, the user must be told** — the Gap Analysis reason for a rationed goal should say so explicitly (e.g. "capped by weekly capacity — your targets exceed available time by Xh"), not silently under-deliver. This is the difference between a bug and an honest constraint.

If Part 2's fix makes capacity *smaller*, rationing may start firing where it previously didn't — so land Parts 2 and 3 together and re-check the numbers.

## Part 4 — Report, don't guess

After implementing, run Plan Week against a realistic profile (multiple goals incl. a body goal, 5 weekday anchors with travel) and **report in your summary**: `availableMins`, `targetedMins`, whether rationing fired, and the top rejection reason per short goal. If goals are still short after Parts 1–3, that output identifies the next real constraint — do not start relaxing rules speculatively.

## Scope guard

Allowed: `src/lib/calendar/ai/plan-week.ts` (diagnostics plumbing + logging), `src/lib/scheduling/capacity.ts`, `CapacityCommitmentInput` call sites, `src/components/calendar/plan-week-modal.tsx` (reason text only), `src/lib/calendar/travel.ts` only if a helper export is needed. Do **not** change the relaxation ladder, goal-contract math, anchor immovability, travel semantics, or morning-routine anchoring from prompts 30/32/33. `npm run build` passes.

## Verification

1. Gap Analysis shows a human-readable reason under every short goal; a fully-satisfied week still shows no gap panel.
2. Capacity: a profile with 5 anchors × 15min travel each side shows `commitmentMins` higher than before by exactly the resolved weekly travel total; merged travel between adjacent anchors is counted once.
3. Rationing: on a deliberately over-subscribed profile, goals are capped AND the reason says so; on a week with headroom, `allocateDayShares` is a no-op and every goal gets its full contract.
4. Regression: a simple profile (3 goals, no anchors, no travel) plans identically to before across all three variants.
5. Report the four numbers from Part 4.
