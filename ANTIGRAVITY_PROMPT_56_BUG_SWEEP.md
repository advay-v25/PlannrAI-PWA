# PROMPT 56: Bug sweep: lost data, wrong coach moves, stuck chat

Branch: `fix/apply-claude-changes`.

**Commit the finished Prompt 55 work first.** It typechecks and its tests pass. Line numbers below assume it is in place.

Make one commit per part (A to D), so any part can be reverted alone. Items marked **[reproduced]** were run against the current code. The rest were confirmed by reading it. If the code disagrees with this document, trust the code and say so.

---

## Part A. Lost data (do this first)

### A1. "Clear Schedule" deletes the whole history

`src/app/api/settings/update/route.ts:68-76`. The comment says "Delete all future non-anchor schedule blocks to keep past history for analytics". `today` is computed and never used. The delete has no date filter, so every past block goes too, along with the weekly review's data.

- Add `.gte('date', today)`, with `today` in the user's timezone (`profiles.timezone`, then `DEFAULT_TIMEZONE`, via `nowInTimezone`).
- Keep today's blocks that are already `done`.
- Settings page copy (`src/app/app/settings/page.tsx`, Clear Schedule card): "Clears today's remaining blocks and everything after. Past weeks are kept."

### A2. Pausing, archiving or deleting a goal deletes work finished today

`src/app/api/goals/route.ts:275-281` and `:327-333` delete every block for the goal from `today` onward, whatever its status. A session completed this morning disappears.

- Add `.neq('status', 'done')` to both deletes.
- `today` is the UTC date in both. In India between 00:00 and 05:30 that is yesterday, so yesterday's blocks go too. Use the user's timezone.

---

## Part B. The coach makes wrong moves

### B1. The three quick actions ignore the user's real hours **[reproduced]**

`src/app/api/coach/quick-action/route.ts:224` selects `first_name` from `profiles`. That column does not exist, only `full_name` and `preferred_name`, so the whole query fails and `profile` is null. Every setting then falls back to a default: wake 07:00, sleep 23:00, no morning routine.

With a user who wakes at 10:00 and has a 45-minute routine, "Reduce today's load" moved Gym to **07:00**. With the column removed it chose 10:45.

- Remove `first_name` from that select. It is not used.
- `src/app/api/coach/message/route.ts:85` has the same bug, so the saved timezone is ignored and the name is always blank. Select `full_name, preferred_name, timezone` and derive the first name the way `src/lib/calendar/context-builder.ts:383` does.
- `src/lib/coach/context-builder.ts:362` reads `profile.first_name`, so Donna calls everyone "there". Fix it the same way.
- In all three places, log the query's `error`. Discarding it is why this stayed hidden.

### B2. "Reduce today's load" moves high-importance goals **[reproduced]**

`quick-action/route.ts:117-122`: `isHighPriority` reads `goal.priority`. The app only ever writes `importance`, and `priority` stays at its default, `'medium'`. So no goal counts as high priority. Gym, set to high importance, was moved off the day.

- Select `importance` (`:258`) and use it. Fall back to `priority` only when `importance` is null.

### B3. Anyone with a bedtime after midnight is told there is no free time **[reproduced]**

`src/lib/coach/response-generator.ts:224-225` handles `00:00` and nothing later. A 01:00 bedtime becomes minute 60, before wake time, so every day has zero slots. An empty day returned no options at all. The same day with a 23:00 bedtime returned two.

- If bedtime is at or before wake time, treat the end of the day as 1440. `findFreeSlot` in the quick-action route already does this.

### B4. A dead option is marked Recommended **[reproduced]**

`buildCoachOption` (`:962`) takes `isRecommended` and never uses it, so `:1075` always recommends the first option. On a full day that is "No free time today", which has no operations and fails when applied.

- Set `recommended` from the parameter.
- Do not send options that have no operations. Two real options are better than three with a dead one.
- If none remain, send the existing "can't find a single free gap" reply.

### B5. Shortening is silent, and can overlap the next block **[reproduced]**

- A 120-minute Gym with 43 minutes free was offered as "Move to 12:47 today". Nothing said it would be cut to 43 minutes.
- Replacing a 15-minute block that is followed by dinner produced a 30-minute block running into dinner. `:918` uses `Math.max(30, …)`, which overrides the clamp its own comment promises.

Fix:

- Drop the `Math.max(30, …)` at `:918`. If the freed slot is under 30 minutes, skip that candidate and try the next.
- When a block will be shortened, the option must say so: "43 min instead of 120".
- Rank full-length options first. Never recommend a shortened option while a full-length one exists.

### B6. The coach offers the time the user just said is taken **[reproduced]**

"I have a meeting at 2:30pm today, reschedule what I had for then", with Gym at 14:00 to 15:00, offered **"Move to 15:00 today"**. That is half an hour into the meeting.

- When the target was resolved by a time in the message, treat that time as busy when searching for slots on that day. Use the length or end time if the user gives one, otherwise 60 minutes.
- This applies to all three options.

### B7. Odd start times

"Move to 12:47 today" is simply the current minute. Round the earliest allowed start up to the next 15 minutes.

### B8. Energy is read on the wrong scale

The check-in is 1 to 5, in both the UI and the database. The coach treats it as 1 to 10:

- `src/lib/coach/context-builder.ts:429-431` switches to minimal mode at 3 or below, so a neutral 3 out of 5 counts as low energy. Make it 2 or below.
- `response-generator.ts:347`, `:348`, `:374` and `:2434` print `/10`. Print `/5`.
- The missing-value fallback at `context-builder.ts:295` is 5, now the maximum. Use 3.

### B9. The coach never sees recent energy trends

`src/lib/coach/context-builder.ts:250` selects `notes` from `daily_logs`. That column does not exist, so the query fails and the trend is always empty. Remove `notes` there and from the trend mapping below it.

---

## Part C. The chat gets stuck or misleads

All in `src/hooks/use-coach.ts` unless stated.

1. **A slow reply locks the chat.** `apiClient` gives up after 90 seconds with an `AbortError`. The handler at `:318` assumes the user pressed Stop and returns without clearing `isLoading`, so the input stays disabled until a reload. Check `abortController.signal.aborted`: if the user did not stop it, treat it as a normal failure.
2. **Stop puts "Prompt cancelled." in the input box.** The button is meant to give the message back for editing. `stopGenerating` (`:148`) returns the status text instead. Return the user's last message, and remove that message from the thread.
3. **A failed send throws the message away.** `:324` removes it from the thread and the input is already cleared. Keep the message, mark it failed, and offer "Try again" on it.
4. **Undo can revert the wrong change.** The Undo on each message calls `undo()`, which always uses the most recent token. Pass that message's own `undoToken`. After a successful undo, clear it so the button goes away. When undo fails, tell the user. Today it fails silently.
5. **Long chats lose their newest messages.** `src/app/api/coach/history/route.ts:54-55` sorts oldest first and takes 50. Take the newest 50, then reverse.
6. **Undo disappears after reopening a chat.** The client reads `m.undo_token` (`:554`). The server sends `patch_version_id`. Map it.
7. **New chats do not appear under Recents.** The list loads on mount and after quick actions only. Refresh it after the first reply in a new conversation.
8. **A chat closed while applying stays on "Applying…" forever.** `isApplying` is saved to local storage. Clear it on load.
9. **Failed POSTs are sent twice.** `src/lib/api-client.ts:249` retries every method on a 5xx or network error. For the coach that saves the message twice and runs the AI twice. Retry GET only, unless the caller opts in.

---

## Part D. Weekly review, reminders, tests

### D1. Undo does not work for weekly review plans

`src/lib/services/patch-service.ts:890`: `REGEN_OPS` lists `plan_next_week`, but the review sends `plan_current_week`. The snapshot is taken and never restored, so the user sees "Could not undo automatically." Add `plan_current_week`. Keep the old name, for saved runs.

### D2. The Monday review drops travel time

`patch-service.ts:1749` loads commitments without `travel_time_before` and `travel_time_after`, then rebuilds the week's anchors from them, so travel is saved as zero. Add both columns. `src/lib/services/week-writer.ts:309` leaves them out of its overlap check too. Use the resolved ranges from `src/lib/calendar/travel.ts` there.

### D3. Donna's nudges use the server's clock

`src/app/api/coach/proactive/route.ts:8-10` takes the date and hour in UTC. In the US that reports blocks as missed hours before they happen. In India it uses yesterday's date until 05:30. Use the user's timezone, and compare full times rather than hours.

Line 25 counts `status === 'completed'`, but blocks are saved as `'done'`, so the "all done" nudge never appears.

### D4. The review's dry run checks the wrong week

`src/app/api/weekly-review/generate-report/route.ts:170` and `src/lib/chain/week-stats.ts:719` test next Monday's week. The review now plans the current one. Point both at the current week when the review window is open.

### D5. Tests

Add `"test": "jest"` to `package.json`. Today only `test:planner` exists, and it skips the coach, scheduling, weekly review, chain and services tests.

---

## Before deploying

`supabase/migrations/20260924000000_commitment_travel_time.sql` must be applied to the live database **before** this branch ships. The planner now selects those columns. Without them the commitments query fails and the planner sees no commitments. Confirm whether it has been applied. Do not apply it yourself.

## Do not touch

- Planner placement in `plan-week.ts`, and the block resolver from Prompt 55.
- How the coach looks. That is Prompt 57, which builds on Part C.
- `exclusionsByDate` in `plan-week.ts` and the unused `omitted` and `shorten` in `week-copy.ts`. They are dead code, not bugs, and can be removed separately.

---

## Verification (required)

1. `npm run build` and the full `npm test` pass. The baseline before Prompt 55 was 165 tests.
2. Add a test for each of A1, A2, B1 to B6, C1, C4, C5 and D1. Each must fail on the old code.
3. A1: with blocks last week, today (one done) and next week, clearing leaves last week and today's done block.
4. B1: a user waking at 10:00 with a 45-minute routine is never given a slot before 10:45.
5. B3: a 01:00 bedtime on an empty day returns options.
6. B6: a meeting at 14:30 never gets an option between 14:30 and 15:30 that day.
7. C1: with a 90-second timeout forced, the input works again and the message offers "Try again".
8. C4: apply two changes, undo the first. Only the first is reverted.
9. Search `src` for `first_name` inside any `.select(`. There should be none against `profiles`.
10. List anything here that you found to be wrong or already fixed.

---

## Note for the human

A1 is the one to care about. If you have ever pressed Clear Schedule, the weeks before that moment are gone, and the weekly review has nothing to show for them.

B1 explains a lot of odd coach behaviour. One column name that does not exist made the quick actions forget your wake time, bedtime and routine, and nothing logged the failure.
