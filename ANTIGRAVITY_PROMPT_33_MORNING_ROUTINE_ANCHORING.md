# FIX PROMPT: Morning Routine must stay at wake time — compress it, never drift it

## Verified root cause (traced end-to-end — do not re-diagnose)

On days with an early anchor that has travel time (Tue/Fri in the founders' week: Financial Management 08:00–09:40, `travel_before: 15`), the Morning Routine is displaced to **10:10** and a goal block gets planned in its place at 07:00.

The chain, in `src/lib/calendar/ai/plan-week.ts`:

1. Anchor zones are built as `resolvedAnchorRanges(...)` (travel-inclusive) **plus a ±15 min buffer** (~line 1569). Financial Management's travel-inclusive range starts 07:45, so its hard zone starts at **07:30**.
2. The Morning Routine template is wake → wake + routine mins = **07:00–07:45** (~line 1513).
3. `resolveBioBlockOverlap` sees the template overlapping the 07:30 zone. The only free gap is 07:00–07:30 = **30 min**, shorter than the 45-min routine, so no placement fits.
4. The resolver therefore **drifts the routine forward** past the anchor to 10:10 — and the now-empty 07:00 slot gets filled by a goal block (Friday's "SiteSmith 07:00–07:30").

Note: the file already carries a comment about this exact 07:00→10:10 symptom and a `prePadded` flag added to fix an earlier version of it. Travel time reopened it, because the ±15 buffer now sits outside a *travel-widened* range.

## Required behavior

**The Morning Routine is anchored to wake time. It is never relocated.** It starts at wake, and when something hard sits in its way it is *shortened*, not moved.

### Rule 1 — No buffer between Morning Routine and travel/anchor

The routine may sit **flush against** a travel band or anchor with zero gap. When placing the Morning Routine, evaluate it against the anchor's **travel-inclusive range without the ±15 min separation buffer** (the raw `resolvedAnchorRanges` value, 07:45 in the example) — not the padded 07:30 boundary. With this alone the founders' case fits perfectly: routine 07:00–07:45, travel begins 07:45.

Travel time itself is never shortened or moved to make room — it stays fully protected.

### Rule 2 — Compress, don't drift

Let `window = (start of the first hard boundary after wake) − wake`. Hard boundary means a travel-inclusive anchor range, sleep, or any Tier-1 zone.

- `window >= configured routine length` → place at full length from wake.
- `0 < window < configured length` → place from wake for **exactly `window` minutes** (compressed). E.g. wake 07:00, travel starts 07:30, configured 45 → routine becomes **07:00–07:30**.
- `window < MIN_ROUTINE_MINS` (use **15**; state it as a named constant) → skip the Morning Routine for that day entirely. Do not place a stub, and do not relocate it.

*(If the founders would rather the floor be 10 minutes or have no floor at all, that's the one number to change — call it out in your report.)*

### Rule 3 — Never drift the Morning Routine

Pass `maxDriftMins: 0` for the Morning Routine (or resolve it ahead of the generic Tier-2 path). Under no circumstances may it appear later in the day. Other bio blocks (meals, wind-down) keep their existing drift behavior unchanged.

### Rule 4 — Nothing else may take the morning slot

Whenever a Morning Routine exists for a day (full or compressed), `wake → routine end` is a protected zone: no goal, flex, or coach-placed block may be scheduled there. This is what stops "SiteSmith 07:00–07:30" appearing where the routine belongs.

## Apply in both generators

- `src/lib/calendar/ai/plan-week.ts` — the Tier-2 resolver path described above.
- `src/app/api/calendar/generate-today/route.ts` — the programmatic Morning Routine (wake → effectiveWake) must use the same compression rule when an anchor's travel-inclusive range starts before `effectiveWake`, rather than producing an overlapping or dropped block. Keep the existing exemption that stops the routine being filtered out by its own zone.

Breakfast and other meals continue to resolve *after* the routine's final position, as they already do — verify they land sensibly once the routine returns to 07:00 (breakfast legitimately moves past an 08:00–09:40 anchor; that is expected, not a bug).

## Scope guard

Allowed: `src/lib/calendar/ai/plan-week.ts`, `src/app/api/calendar/generate-today/route.ts`, and `src/lib/calendar/travel.ts` only if a helper is genuinely needed. Do **not** change travel resolution semantics from prompt 32, anchor immovability, meal/wind-down drift behavior, the goal-contract math, or any UI. `npm run build` passes.

## Verification

Reproduce the founders' week exactly: wake 07:00, morning routine 45 min, anchor "Financial Management" Tue/Fri 08:00–09:40 with `travel_before: 15`.

1. **The reported bug is gone:** Tue and Fri show Morning Routine at **07:00–07:45**, flush against the 07:45 travel band, with no gap and no overlap. Nothing appears at 10:10.
2. **No goal in the morning slot:** no goal/flex block is placed between 07:00 and the routine's end on any day.
3. **Compression:** set `travel_before: 30` (travel starts 07:30) → routine renders **07:00–07:30**; travel is untouched at its full 30 minutes.
4. **Floor:** set the anchor to 07:10 with travel 0 → window is 10 min, below the floor → routine is skipped that day, not drifted, not stubbed.
5. **No regression on clear days:** Mon/Wed/Thu/Sat/Sun still show Morning Routine 07:00–07:45 and Breakfast 08:00–08:30, byte-identical to before.
6. **Other bio blocks unaffected:** meals and wind-down still drift as they did.
7. Both generators: verify via Plan Week **and** Plan My Day on a Tuesday.
8. Report which `MIN_ROUTINE_MINS` value you shipped.
