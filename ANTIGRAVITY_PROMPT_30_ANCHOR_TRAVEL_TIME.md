# FEATURE PROMPT: Travel time on anchors (commitments)

Users need to reserve travel time around fixed commitments — you must leave for class before it starts and get back after it ends. Today an anchor blocks only its own hours, so the generator happily schedules a study block that ends the same minute a class starts across campus.

## Product spec (implement exactly)

Every commitment gains two optional values:

- **Travel time** — minutes reserved *before* the commitment starts (leaving/commuting to it).
- **Travel time back** — minutes reserved *after* it ends (returning).

Both use the same value set: **None (default), 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60** — multiples of 5, capped at 60. None = 0.

**Auto-mirroring:** when the user sets *Travel time*, *Travel time back* automatically mirrors it (set 20 → back becomes 20). The moment the user edits *Travel time back* directly, it becomes independent and stops mirroring for that commitment. Editing travel-before again must not clobber a value the user explicitly chose.

**Control style:** use a native `<select>` for each. On iOS this renders as the scrolling wheel picker the founders asked for (like Apple alarms/timers) with zero extra code, and as a standard dropdown on desktop. Do not build a custom wheel component.

**Field placement (both UIs, exactly this order):**
1. Start time
2. **Travel time** ← new, directly below start time
3. End time
4. **Travel time back** ← new, directly below end time
5. Days repeated

## Where it must appear

1. **Settings → Commitments** — `src/app/app/settings/_components/commitments-manager.tsx`. The form currently renders Start and End side-by-side (~lines 174–181) with Days below (~line 185). Restructure to the order above (a two-column grid of Start/Travel and End/Travel-back is fine as long as the reading order matches the spec) for both the **add** and **edit** paths — the edit path must load existing travel values.
2. **Onboarding → Anchors** — `src/components/onboarding/steps/step-3-anchors.tsx`. Same two controls, same order, same mirroring behavior, saved through the existing onboarding submit path.

## Data

New migration in `supabase/migrations/`:
- `commitments.travel_time_before` int not null default 0
- `commitments.travel_time_after` int not null default 0
- Use `IF NOT EXISTS`; safe to re-run. Constrain to 0–60 if convenient.

Thread both fields through: the commitments read/write API routes, the onboarding complete route's schema, `src/lib/calendar/context-builder.ts` (~line 418, where commitments are mapped into `ctx.commitments`), and the TypeScript types in `src/types/database.ts`.

**Critical:** actually apply the migration to the live database and confirm it. A previous migration (`morning_routine`) sat unapplied for weeks and silently broke that feature — do not repeat it.

## Scheduling behavior (the functional core)

Travel time is **protected exactly like the anchor itself** — nothing may be scheduled inside it, ever. Extend every place a commitment becomes an exclusion zone so the zone runs from `start_time − travel_time_before` to `end_time + travel_time_after`, with the existing buffers still applied *outside* that extended range:

- `src/app/api/calendar/generate-today/route.ts` (~line 320) — `commitmentZones` currently uses `start − 30` / `end + 30`. It must become `start − travel_before − 30` / `end + travel_after + 30`.
- `src/lib/calendar/ai/plan-week.ts` (~line 1560) — `commitmentsByDay` currently uses `start − 15` / `end + 15`. Same treatment with travel added.
- Any other path that derives zones from `ctx.commitments` or from anchor blocks (grep for `commitmentZones`, `commitmentsByDay`, and the existing-block exclusion loader) must respect travel too — including the coach's reschedule/quick-action slot finders, so Donna can never move a block into someone's commute.

**Do not change the anchor block's own `start_time`/`end_time`.** A class from 09:00–15:00 stays 09:00–15:00 in the data. Travel is carried alongside so nothing that reads block times breaks.

## Rendering

In `src/lib/calendar/anchor-service.ts` (~line 37), where commitments are materialized into anchor `schedule_blocks`, carry the travel values into the block's existing `meta` object (e.g. `meta.travel_before`, `meta.travel_after`) alongside `original_anchor_title`.

In the calendar grid, an anchor with travel renders as **one block** spanning `start − travel_before` to `end + travel_after`, drawn in three segments:
- a leading travel band (when > 0),
- the anchor body — styled exactly as anchor blocks are today,
- a trailing travel band (when > 0).

The travel bands use a **visibly different, quieter shade of the same anchor styling** — consistent with the monochrome block design: same card surface, reduced-emphasis fill/opacity, dimmed text. They must read as "part of this anchor, but not the anchor itself." Keep the title in the body segment only; the bands can carry a small label (e.g. "Travel") or stay bare, but must never overflow when travel is only 5 minutes — at small heights, render the band as a plain shaded strip with no text. Apply in week view, day view, and the agenda/inspector wherever anchors render. Correct in light and dark mode.

## Scope guard

Allowed: the migration, `commitments-manager.tsx`, `steps/step-3-anchors.tsx`, commitments API route(s), onboarding complete route, `context-builder.ts`, `anchor-service.ts`, `generate-today/route.ts` + `plan-week.ts` (zone math only), coach slot-finder zone math, calendar block rendering files, `database.ts` types. Do **not** touch goals, Mindspace, notifications, auth, or anything unrelated. Do not alter existing buffer sizes — travel is additive. `npm run build` passes.

## Verification

1. Settings and onboarding both show Travel time under Start and Travel time back under End, above Days, with options None→60 in fives; iOS renders them as wheel pickers.
2. Mirroring: set travel 20 → back shows 20. Edit back to 10 → independent. Change travel to 30 → back stays 10.
3. Persistence: save, reload, reopen the edit form — both values load correctly; existing commitments created before this feature default to None and behave exactly as before.
4. **Scheduling:** commitment 09:00–15:00 with travel 30/15 → Plan My Day and Plan Week place nothing between 08:30 and 15:15 (plus existing buffers); with travel None, output is identical to pre-feature behavior.
5. Coach flows (reduce load, fix schedule, do more today) also never place a block inside a travel window.
6. **Rendering:** the anchor shows leading/trailing shaded bands contiguous with the body, both themes, week + day view, no overflow at 5-minute bands, no visual gap between band and body.
7. Edge cases: travel that would start before wake time or cross midnight must not corrupt the schedule — clamp sensibly and surface a warning in the form rather than silently producing an invalid zone.
8. Confirm the migration is applied to the live database (state how you verified).
