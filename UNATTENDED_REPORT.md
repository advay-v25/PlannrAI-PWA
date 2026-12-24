# Unattended run, 24 Dec 2026

Finished. Nothing has been pushed, merged or deployed, and the live database was not changed. The code was tested with mocks, and the changed screens in a real browser against a made-up backend (Prompt 61). Not tested since Prompt 57: real AI replies. Never tested: your account or the real database.

## 1. Needs you

- **Two deletes were not limited to the signed-in user in the code.** Removing a commitment (`api/anchors`) and deleting a block through `calendar-engine.ts`. Only the database's row-level security stood in the way. Both are fixed on `chore/unattended-sweep`. The first migration turns row-level security on for `schedule_blocks`; please check in Supabase that it is still on.
- **Planning the week again removes blocks you ticked off today.** Earlier days are kept. An existing test says this is intended (it also covers future days, where a tick makes no sense), so I left it. Should today's finished blocks stay?
- **Most backup AI providers fail.** Seen on 24 Dec at about 14:30: OpenRouter is out of credit, the Cerebras model `llama3.1-70b` does not exist, and Groq's `gpt-oss-120b` refuses the scheduling prompt as too long (8,376 tokens against a limit of 8,000). Gemini was sometimes overloaded. When it is, Donna can only say something went wrong.
- **Two things need a migration (none written).**
  - `habit_stacks` has no `name` or `steps` column, so Donna can never create a habit stack. Add the columns, or take that ability away from her.
  - The table `context_snapshots` was never created: its migration is saved as `.txt`. Only code nothing calls uses it.
- **`test-delete-auth.js` in the repo root deletes a real account when run.** Consider removing it.
- **"Ask before changing" in Settings does nothing.** Donna acts without asking when a request is clear (Prompt 57), and never reads that setting. Decide: make her follow it, or remove it.

## 2. Check by hand

Signed in, on your own account. None of this has been tested against it.

1. Coach: "I have a meeting at 2:30pm today, reschedule what I had for then". Tap a time, reload (the thread should look the same), then Undo.
2. "Redo my week", then Undo.
3. Open a chat from before today.
4. Type a request, use a chip, follow "Do more today" from Home. Then open the coach in a second browser: one chat, in order.
5. Leave the tab open overnight. The next day should start empty, with yesterday read-only.
6. On a phone: the input stays above the keyboard.
7. Rename the coach in Settings to "Max", try "Max, move reading to 5pm" (it should answer straight away), ask "what's your name?", then reset.
8. "remove the last 30 minutes of gym", and two requests in one message. Both now go to the AI, so they take a second or two.
9. Onboarding with a new test account, including at least one commitment and goal.
10. Chat theme: pick one on your laptop, then open the coach on your phone. It should be there too.
11. Apply a plan on the calendar, then use Undo there. It never worked before, so nobody has seen it work.

## 3. Done

- Prompt 57: `9afbbc7`, `e220bf8`, `402b36e`
- Prompt 59, custom coach name: `2f46bb5`
- Prompt 60, Donna reads the whole message before acting: `3a2412a`
- Prompt 58 task 1, a second look at 56, 57 and 60: 20 problems fixed, with 43 new tests (`bf1488b`). The worst: "maybe later" could carry out what she had asked about, "cancel gym on Monday" could delete last Monday's, and a made-up block id could delete a finished block of the same name.

On `chore/unattended-sweep`:

- Task 2, columns the database does not have: `04917b8`. The Undo after applying a plan never worked because of this; now it does. A test compares every query with the migrations.
- Task 3, "today" by the UTC date: `330284f`
- Task 4, routes that delete or replace: `5cd2755`. Removing a commitment also wiped its past days. A failed write could leave a day empty. 37 new tests.
- Task 5, writes that failed silently: `3e77ec5`. Onboarding was the important one: it could say "done" with no goals or commitments saved. It now fails, and trying again adds nothing twice. Bookkeeping failures (streak, audit log, memory) are logged.
- Task 6, lint: `d470fa5`. 43 of 49 fixed. The six left are in components nothing uses.
- Task 7, dead code: see `DEAD_CODE.md`. 44 routes and 84 files look unused. Nothing was deleted.
- Prompt 61, chat: `e165f75`. "Thanks" gets an answer at once, and "my next block" means the next one. 34 new tests.
- Prompt 61, screens: `695a227`. Theme, Plan Week, Optimize Day, dropdowns, calendar, goal page, to-do board, notification switch and coach were checked at 1280px and 390px. The lint changes broke nothing. Two older faults turned up and are fixed: on a phone the calendar's last buttons, including "add a block", were off the screen, and every block faded in twice when the calendar opened.
- Prompt 62, "fix(coach): answer to the name the user chose": "Max, move reading to 5pm" and "thanks Max" no longer wait for the AI. "Add call with Max" keeps the name. 70 new tests. If something on the calendar or to-do list starts with that name, messages with the name go to the AI as before.
- Prompt 64, chat themes (two commits). Seven bubble colours, each with a solid background, a gradient or none, in dark and light. The palette button at the top of the coach opens the picker; Settings has a link to it. The choice is saved with your profile, and a copy in the browser avoids a flash of the default. If saving fails it says so once, keeps your choice and tries again on the next visit. 66 new tests, and 224 checks in a browser against a made-up backend at 1280px and 390px, dark and light. One change outside the chat was needed: on the coach page the phone's navigation bar is now solid, because its icons disappeared on bright gradients.
- Prompt 65, your own picture as the background. JPG, PNG or WebP up to 15 MB, by button or by dropping it on the panel, with a dim slider. It is made smaller, turned upright and stripped of location and camera details, and it stays in that browser: nothing is uploaded. Someone else signing in there does not see it. 43 new tests, and 94 checks in a browser. Tested in Chromium only, so try it once in Safari.
- Prompt 66, large quick prompts in a new chat. They shrink into the small row once the chat starts, and come back if the message is stopped. They sit side by side when the chat is wide enough and are stacked otherwise, for example on a tablet with both sidebars open. 13 new tests, and 354 checks in a browser at 1280, 768, 390 and 360px.

## 4. Not done

- Task 3 left `goal-scheduler.ts` on the server's clock, because changing it would move where the planner puts blocks. The daily AI limits still reset at midnight UTC.
- Task 6 warnings left, because the files are unused: `goal-interpret.tsx`, `habit-stacks.tsx`, `habit-stack-tile.tsx` (2), `undo-toast.tsx`, `real-time-indicator.tsx`.
- Task 5 left about 20 silent writes alone, all in routes and files nothing uses (see the dead code list): `ai/translate`, `deviation`, `goals/execute`, `goals/generate-strategy`, `habit-stacks/assist`, `habit-stacks/[id]/complete`, `routines/apply-to-calendar`, `week-service.ts`, `session-manager.ts`, `operation-logger.ts`, `optimization-service.ts`, and `applyPatch` in `calendar-engine.ts`.
- The first plan after onboarding assumes the commitments are on the calendar. If only that step fails, it is logged and the next planned week repairs it.
- Saying "undo" when the newest change can't be undone still stops there and says why. It does not go on to an older change, because that would be a guess.
- Dragging a block on the calendar works, but the block stays put until you let go. It was like that before this work.
- "Next Friday" said on a Thursday means tomorrow, not the week after. Also not new.

## 5. Final results

On `chore/unattended-sweep`, 24 Dec 2026, after Prompt 66. `npm test`:

```
Test Suites: 44 passed, 44 total
Tests:       808 passed, 808 total
Snapshots:   1 passed, 1 total
```

`npx tsc --noEmit`: no output, exit code 0. `npm run build`: exit code 0.
