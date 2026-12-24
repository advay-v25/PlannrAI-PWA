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
- **Planning only today again can drop a rescheduled block (Prompt 72).** Planning a week or a day now keeps what you rescheduled, so missed blocks can go anywhere in the next seven days. One case is left: "redo my day" (or a new plan for one day) can only use that day, and there is at most one body block a day. If the new plan has its own Gym, the rescheduled one is taken off, and she says "There was no room left for Gym." Undo brings it back. Should it move to another day instead?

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
- Prompt 67, a round of fixes on the three above: `169b197`, `db298ee`. See section 6.
- Prompt 68, an open tab notices that someone else signed in: `7636496`. 11 new tests, and 33 checks with two tabs in a browser.
- Prompt 69, the chat history follows the chat theme: `de1aa72`. 3 new tests, and 632 checks in a browser at 1440, 1024, 768 and 390px.
- Prompt 70, rescheduling missed blocks: `a4ce4c5` (a block moved ahead loses its mark, however it is moved, and Undo puts the mark back) and `b3f3e50` (Donna's plan for a list of missed blocks, without AI). 61 new tests, and 24 checks in a browser at 1280px and 390px.
- Prompt 71, the daily review: `184e4f7`, `aac3d76`, `35ec4a4`, `f539664`, `eb8f5e1`, `334c3f0`. The Day page inside Review, the card in the morning, and "Day by day" in the weekly review. No AI. 78 new tests, and 208 checks in a browser at 1280, 768 and 390px, dark and light.
- Prompt 72, planning keeps what was rescheduled: `f53618b`, `f6effcd`, `5824db6`, `0e4396e`. The weekly review, "redo my week", "redo my day" and the calendar's plans write the new plan first and then find the rescheduled blocks a place around it. If there is none, you are told. Copying last week counts such a block once, on its own day. 40 new tests, and 14 checks in a browser at 1280px and 390px.

## 4. Not done

- Task 3 left `goal-scheduler.ts` on the server's clock, because changing it would move where the planner puts blocks. The daily AI limits still reset at midnight UTC.
- Task 6 warnings left, because the files are unused: `goal-interpret.tsx`, `habit-stacks.tsx`, `habit-stack-tile.tsx` (2), `undo-toast.tsx`, `real-time-indicator.tsx`.
- Task 5 left about 20 silent writes alone, all in routes and files nothing uses (see the dead code list): `ai/translate`, `deviation`, `goals/execute`, `goals/generate-strategy`, `habit-stacks/assist`, `habit-stacks/[id]/complete`, `routines/apply-to-calendar`, `week-service.ts`, `session-manager.ts`, `operation-logger.ts`, `optimization-service.ts`, and `applyPatch` in `calendar-engine.ts`.
- The first plan after onboarding assumes the commitments are on the calendar. If only that step fails, it is logged and the next planned week repairs it.
- Saying "undo" when the newest change can't be undone still stops there and says why. It does not go on to an older change, because that would be a guess.
- Dragging a block on the calendar works, but the block stays put until you let go. It was like that before this work.
- The "Locked" button on a block does nothing: the change is not saved. Found while doing Prompt 70; it is older. Fixing it would also lock every block that is edited by hand, because the app sends "locked" with each edit.
- "Next Friday" said on a Thursday means tomorrow, not the week after. Also not new.

## 5. Final results

On `chore/unattended-sweep`, 25 Dec 2026, after Prompt 72. `npm test`:

```
Test Suites: 56 passed, 56 total
Tests:       1005 passed, 1005 total
Snapshots:   1 passed, 1 total
```

`npx tsc --noEmit`: no output, exit code 0. `npm run build`: exit code 0.

## 6. Chat look

A second look at the chat themes, your own picture and the quick prompts (Prompts 64 to 66). A reviewer who had not seen the work compared it with the three prompts. Nearly everything was there. It listed 16 faults, none of them serious.

**Fixed: 15 of the 16**

- Saving a theme and a coach name in the same second could lose one of them. Now both are kept.
- A tab left open after someone else signed in could save its theme or picture to the wrong account.
- Coming back to the window made the nudge blink and the quick prompts jump.
- Asking something while a past chat was still opening threw you out of that chat. Now you stay in today's chat.
- The quick prompts could flash up in a chat that already had messages.
- An old choice that was never saved could replace a newer one from another device.
- Pictures: other tabs now follow. If a new picture can't be stored, the old one no longer comes back. A failed removal says so. "On another device" is no longer shown when the browser blocks storage. Deleting your account also removes the picture if your profile had not loaded.
- On a phone, the open theme panel hid errors and "Back to today".
- Escape in an open option also closed the theme panel.
- A picture dropped just beside the panel made the browser leave the page.
- The keyboard focus got lost after choosing a quick prompt.

Fixed later, in Prompt 68 (`7636496`): a tab left open under the previous account kept showing that person's data, and what was done there landed in the new person's account. When someone else signs in, the tab now loads the app again as that person. When you sign out in one tab, the others go to the login page. Being offline throws nobody out.

Changed later, in Prompt 69 (`de1aa72`): the list of past chats and the theme panel now follow the chat theme, with one background behind all of it. The open chat has the colour of your own bubbles. With the background "None" only the open chat looks different. Two chats both called "Today" are told apart by the time, as in "Today 09:12".

Also fixed, from its list of suspicions: a live update of your profile with parts missing could reset the theme, the chat could stay blank for a while when offline, and photos with stray bytes between their sections were refused.

The 16th was not a fault: the spinner already stands still when the device asks for less motion.

**Left, and why**

- If someone stops halfway through onboarding, their answers stay in that browser, and the next person to start onboarding there would see them. Found by reading the code while doing Prompt 68; it is older.
- The old theme can come back for a moment if another change to your profile arrives late.
- In browsers that can't write WebP, a PNG or WebP picture is kept as PNG, so it can take a few MB. JPG would lose see-through parts.
- A JPG that is cut off at the end is refused as damaged, even if some browsers would still show it.
- `PUT /api/profile` can still lose one of two changes made at once, but nothing in the app calls it. Onboarding has the same pattern, but runs before the coach can be used.
- With the text at 200% on a very small phone (360 by 640) everything can be reached, but little room is left for the messages.

**Checked in Chromium, against a made-up backend**

- 748 checks on themes, pictures, quick prompts and these fixes, none failed.
- Home, Goals, Mindspace and Review look the same as before Prompt 64, in dark and light, at 1280px and 390px. Calendar differs by at most 16 pixels in dark mode. Settings has the new "Chat theme" row.
- Selected text was readable on every page checked.
- 200 messages scroll smoothly on a phone-sized window with the processor slowed 4 times, with a gradient and with a picture (no frame over 34 ms).
- No approved colour was changed.

Written but not tried out, because they are hard to provoke: a full or failing storage while replacing or removing a picture, removing the picture when an account is deleted, a picture added in a tab under the previous account, errors showing while the theme panel is open on a phone, a profile update with parts missing, the wait for an expired session offline, and photos with stray bytes.

Safari, a real phone, your account and the real database were not tested.

**Try on your own phone**

1. Choose a few themes in dark and light, then a photo you took upright. It should be the right way up.
2. With the photo as background, tap the message box. The picture should not jump when the keyboard opens.
3. Choose a theme on the phone, then open the coach on your laptop. The theme should be there; the picture stays on the phone.
4. Rename the coach right after choosing a theme, then reload. Both should be kept.
5. Start a new chat, tap a quick prompt, stop it. The large prompts should come back.
6. Set the phone's text size to the largest and open a new chat.
