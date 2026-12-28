# PROMPT 55: The coach resolves "what I had at 2:30" to Sleep — fix the block resolver

Branch: `fix/apply-claude-changes`.

Reported: *"I have a meeting at 2:30pm today, reschedule what I had for then"* → Donna replied *"you want to reschedule **Sleep** for 420 minutes"* and offered three options for moving a seven-hour sleep block.

The three-option generator is working correctly. It is being handed the wrong block.

---

## §1. Verified root cause — traced end to end, do not re-diagnose

The target block is chosen by the server-side pre-resolver at `src/app/api/coach/message/route.ts:144-245`. Its result short-circuits everything downstream: `findMissedBlock` (`src/lib/coach/response-generator.ts:563`) returns it immediately without any further check.

Four faults compound:

**a. The day filter is also applied as a score, so every block on the day ties.**

`/\btoday\b/` matched at `:160`, so `targetDate = today` and `nearbyDates = [today]` (`:195-197`). The query is then already restricted to that one day — and the scorer at `:233-235` *also* awards:

```ts
if (b.date === today) score += 1;
if (b.date === targetDate) score += 10; // Massive bonus for matching the requested day
```

Every candidate is a today block, so **every candidate starts at 11** before any content matching. The bonus discriminates nothing; it only guarantees a tie.

**b. Time matching tests start-time equality, never containment.**

The only time signal is `:217` and `:230`:

```ts
if (b.start_time?.startsWith(t24)) score += 5;
```

The parse is correct — "2:30pm" becomes `14:30` — but `+5` fires only for a block *beginning* at exactly 14:30. "What I had for then" means the block that **covers** 2:30pm. A block running 14:00–15:00 scores zero on time, identically to Sleep. **There is no overlap check anywhere in the resolver.**

So nothing broke the 11-point tie. `Array.prototype.sort` is stable, and the query at `:199-203` has **no `ORDER BY`**, so the winner is whatever order Postgres returned rows in — which favours bio blocks, since the week writer inserts them first. The bug is a tie broken by database row order.

**c. Immutable blocks are eligible targets.**

`IMMUTABLE_TYPES = ['sleep', 'meal', 'wind_down', 'anchor', 'routine']` exists at `src/app/api/coach/apply/route.ts:473`, and `response-generator.ts:697` filters the same types when choosing *destination* slots. The resolver that picks **what to move** has no such filter.

**d. It cannot express uncertainty.**

`:239`:

```ts
// Accept the top-scoring block as long as it has any signal at all
if (scored[0].score > 0) preResolvedBlock = scored[0].block;
```

With the `+10` day bonus every block has signal, so this guard never rejects anything. There is no confidence floor and no ambiguity path — in the one case where asking would obviously have been right.

`findMissedBlock` (`response-generator.ts:557-625`) is no safety net: all four of its strategies are name matching. A message containing no block name was unresolvable by either path.

---

## §2. Resolve by time containment, before scoring anything

Containment is a *decision*, not a weight. When the user names a time, the block occupying that time is the answer — it should not have to out-score anything.

Add this as the first step of the resolver, before the scoring loop:

1. Extract every time expression in the message. **Reuse the two existing regexes** at `:216` and `:219-231` — they already handle `HH:MM` and `h[:mm]am/pm` and convert to 24-hour correctly. Do not write a third parser.
2. For each extracted time `t`, find blocks on `targetDate` that contain it:
   ```
   contains(b, t) =
     start < end  ?  (t >= start && t < end)          // normal block
                  :  (t >= start || t < end)          // overnight block, e.g. 23:00–06:00
   ```
   The overnight branch matters in both directions: it must match a genuine 23:00–06:00 sleep block at 01:00, and it must **not** match it at 14:30.
3. **Exactly one containment hit → that is the target.** Return it and skip scoring entirely.
4. More than one hit → §5.
5. No hits → fall through to the existing scorer, with §4's changes.

Note that `end` is exclusive: a block ending at 14:30 does not contain 14:30.

## §3. Immutable blocks are never rescheduling targets

Promote the existing constant to a shared module and import it in both places — `apply/route.ts:473` and the resolver. **Do not declare a sixth copy of this list**; the codebase already has several near-duplicates (`:697`, `:1636`, `VALID_BLOCK_TYPES` at `:104` and `apply/route.ts:191`) and that is part of how the resolver came to disagree with the applier.

Filter candidates against it **before** both containment and scoring.

When the only containment hit is immutable, say so specifically rather than falling through to the next-best block:

> *"That's your Sleep block (00:00–07:00) — I can't move that. Did you mean something else at 2:30?"*

An anchor gets the equivalent answer about a fixed commitment. Falling through silently is how a request to clear 2:30pm became an offer to move sleep.

## §4. Stop the day filter from doubling as a score

- **Remove the blanket `+10`** at `:235`, or apply it only when `explicitDayFound === false`. When an explicit day was found, `nearbyDates` is already `[targetDate]` and every candidate satisfies the condition — it is pure noise that masks every real signal.
- Reconsider `+1` for `b.date === today` (`:234`) on the same grounds.
- **Add `.order('start_time')` to the query** at `:199-203`. With the other fixes a tie should no longer decide anything, but an unordered query makes behaviour depend on row order, which is untestable and will differ between environments.
- Keep `+5` for a start-time match and `+3` for `status === 'missed'`. Those are real signals.

## §5. Ambiguity asks; it does not guess

Replace the `score > 0` guard at `:239` with a **margin** requirement: accept the top candidate only when it beats the runner-up by at least the weight of one real signal (5 is the natural value — a time hit). A top score that merely ties, or wins by a point, is not a resolution.

When the margin is not met, or §2 step 4 found multiple containment hits, **do not set `preResolvedBlock`**. Route to the clarification path that already exists at `response-generator.ts:2245-2250`:

```ts
summary = `Which block would you like to reschedule? I can see: ${blockList}. Mention the block name or time and I'll find the best slot.`;
```

It already lists candidates with their times, which is exactly right. Make sure the candidates it lists are the tied ones, not an arbitrary first three (`:2243` currently uses `.slice(0, 3)` over all planned blocks).

## §6. Give `findMissedBlock` the same time resolution

`response-generator.ts:557-625` is the fallback when no `pre_resolved_block` is set, and it is name-only. Insert containment matching from §2 as a new step between the `preResolved` short-circuit (`:563`) and the `block_reference` match (`:571`), using the same shared helper. Apply the §3 immutable filter there too.

Factor the containment logic into one exported function used by both call sites. Two implementations will drift, and this resolver disagreeing with itself is the category of bug being fixed.

---

## §7. Do not touch

- **The three-option generator** (`:629` onward) and `computeRescheduleOptions`. It is working; it was fed a bad input. The same-goal protection and the destination-side bio filter at `:697` stay exactly as they are.
- `IMMUTABLE_TYPES`' existing use in `apply/route.ts:473` — extend its reach, don't change its meaning.
- The planner, the weekly review, and the work from Prompts 51–54.
- The coach's intent classifier and its prompt text. This is a resolution bug, not a classification bug — `block_reference` being absent was the *correct* classification of a message with no block name.

**Before starting:** `src/app/api/coach/quick-action/route.ts` has uncommitted changes in the working tree. `message/route.ts` and `response-generator.ts` do not. Commit or stash the existing work first so this fix does not get tangled with it.

---

## Verification (required)

1. `npm run build` passes.
2. **The reported case.** With a goal block at 14:00–15:00 today and a Sleep block at 00:00–07:00, the message *"I have a meeting at 2:30pm today, reschedule what I had for then"* resolves to the **14:00–15:00 goal block**. Post the resolver's chosen block and its score trace.
3. **Containment, not start-time equality.** Confirm the block is found even though it starts at 14:00, not 14:30.
4. **End is exclusive.** A block ending at 14:30 is not matched by "2:30pm".
5. **Overnight both ways.** A 23:00–06:00 sleep block matches "1am" and does **not** match "2:30pm".
6. **Sleep can never be a target.** Ask directly — *"reschedule my sleep"* — and confirm the specific refusal from §3, not three options. Same for a meal and an anchor.
7. **Ambiguity asks.** With two overlapping candidates, or no clear winner, confirm the clarification response appears and lists the tied blocks with their times. No block is silently chosen.
8. **The `+10` is gone.** Post the scores for every candidate on a single-day query and confirm they are no longer all identical.
9. **The query is ordered.** Confirm `.order('start_time')` and that results are stable across runs.
10. **One shared containment helper**, used by both `message/route.ts` and `findMissedBlock`. Name it and show both call sites.
11. **One shared `IMMUTABLE_TYPES`.** Confirm no new copy was added and list every remaining duplicate you found, even if you did not merge them.
12. **New resolver tests.** `reschedule-options.test.ts` covers only the option generator, which is why this shipped. Add a resolver test file covering: the reported message verbatim, time-only reference with no block name, containment vs start-time, exclusive end, overnight both directions, immutable refusal, and the ambiguity path.
13. **The option generator is unchanged.** Re-run `reschedule-options.test.ts` and confirm it still passes untouched.

---

## Note for the human

The mechanism here is worth knowing because it is not what it looks like. Nothing in the code reaches for Sleep — the resolver simply had no way to tell Sleep apart from anything else on the day, and Sleep happened to be first out of the database.

The word "today" in your message triggered a filter that narrowed candidates to that one day, and then the scorer awarded ten points for being on that day — to every block that had just been filtered for being on that day. Everything tied at eleven. The one thing that could have broken the tie, the time, is only checked as `start_time.startsWith('14:30')`, so a block running 14:00–15:00 is as unrelated to "2:30pm" as sleep is. With the scores level and no `ORDER BY` on the query, the winner was decided by Postgres row order, and the week writer inserts bio blocks first.

That is why this looked like a hallucination and isn't one. The deterministic engine did exactly what it was told with the block it was given.

The fix I would most want to land is §2, and specifically the part where containment *decides* rather than *scores*. If the user names a time and exactly one block covers it, there is no question to weigh — scoring that case at all is what created room for sleep to compete. Scoring should only be reached when the message gives no time, or when the time genuinely matches nothing.

§5 is the one that will feel worst to implement and matters most. Right now the resolver is structurally incapable of saying "I don't know which block you mean" — `score > 0` always passes. An assistant that quietly picks when it cannot tell is worse than one that asks, because the user has no signal that a guess was made. The copy for this already exists at `:2249`; it just has no path that reaches it.

Finally, the reason this survived a fifteen-file test suite is that `reschedule-options.test.ts` tests the option generator in isolation, with the target block passed in. Every assertion about the hard part — picking the right block from a real schedule and a vague sentence — was missing. §12 is not optional.
