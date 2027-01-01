# Unattended run, 24 Dec 2026

Finished. Nothing has been pushed, merged or deployed, and the live database was not changed. The code was tested with mocks, and the changed screens in a real browser against a made-up backend (Prompt 61). Not tested since Prompt 57: real AI replies. Never tested: your account or the real database.

## 1. Needs you

**Before this is on plannrai.in** (none of it is done, everything is only on your Mac):

1. Look through `chore/unattended-sweep`. It holds all work since Prompt 57, more than 100 commits.
2. **Check the database first.** The branch has one migration that `main` does not: `supabase/migrations/20260924000000_commitment_travel_time.sql` (travel time around commitments). The new code reads those two columns, among others on Goals and in the coach. I may not look in the live database, so I do not know whether it was applied. If it was not, do that before the new version goes online.
3. Push the branch. If Vercel makes a preview of it, open that on your iPhone first and try the list below. A preview uses your real data if it has the same keys.
4. Merge into `main`. `docs/PRODUCTION_CHECKLIST.md` says that Vercel then puts it online by itself.

**Try this on your iPhone.** A real iPhone was never used here:

1. Open it in Safari and from the home screen. The logo should be below the clock, and nothing cut off at the bottom.
2. Open the menu, turn the phone, use "back". The menu should close and the page should work.
3. Coach, Mindspace, New Goal and Settings: tap a field. It should stay above the keyboard.
4. Calendar: scroll, go from Day to Week, drag a block, tap a block to see everything about it. There are no plus signs on a phone any more.
5. Settings: hold "Hold to clear schedule" halfway and let go. **Never hold the delete-account button to the end on your own account.**
6. Turn on a slow connection and go through the pages. You should see the outline of each page, and nothing should jump.

**Questions and older points:**

- **On a phone, asking Donna is now the only way to add a block (Prompt 86).** Tried with a made-up backend and no AI:
  - Works without the AI, in a tenth of a second: "add gym tomorrow at 8pm for an hour", "add dentist on Sunday at 11am", "put painting on Friday morning" (she picks 09:00). If the time is taken, as with "add gym tomorrow at 5pm for an hour" in the test, she names what is there and offers another time to tap.
  - "Put reading on Friday morning" moves a Reading that is already planned. Since Prompt 93 she says so, with the old place, and offers **Add a second one instead** (section 23).
  - "Add gym tomorrow", without a time, goes on the to-do list and not into the calendar. She says so.
  - Freer sentences need the AI: "I need some time for my essay this weekend", "can you find a slot for painting tomorrow?". Since Prompt 93 she says when no AI can be reached, and what still works.
  - Without a connection nothing can be added on a phone. Is this enough, or should there be one quiet way to add a block by hand?
- **Two deletes were not limited to the signed-in user in the code.** Removing a commitment (`api/anchors`) and deleting a block through `calendar-engine.ts`. Only the database's row-level security stood in the way. Both are fixed on `chore/unattended-sweep`. The first migration turns row-level security on for `schedule_blocks`; please check in Supabase that it is still on.
- **Planning the week again removes blocks you ticked off today.** Earlier days are kept. An existing test says this is intended (it also covers future days, where a tick makes no sense), so I left it. Should today's finished blocks stay?
- **Most backup AI providers fail.** Seen on 24 Dec at about 14:30: OpenRouter is out of credit, the Cerebras model `llama3.1-70b` does not exist, and Groq's `gpt-oss-120b` refuses the scheduling prompt as too long (8,376 tokens against a limit of 8,000). Gemini was sometimes overloaded. When it is, Donna can only say something went wrong.
- **Two things need a migration (none written).**
  - `habit_stacks` has no `name` or `steps` column, so Donna can never create a habit stack. Add the columns, or take that ability away from her.
  - The table `context_snapshots` was never created: its migration is saved as `.txt`. Only code nothing calls uses it.
- **`test-delete-auth.js` in the repo root deletes a real account when run.** Consider removing it.
- **"Ask before changing" in Settings does nothing.** Donna acts without asking when a request is clear (Prompt 57), and never reads that setting. Decide: make her follow it, or remove it.
- **At most one body block a day can cost you a rescheduled one (Prompt 72).** When you plan a week, a rescheduled Gym only gets a day without another body block. If the goal is every day, no such day is left, so it is taken off and you are told "There was no room left for Gym." "Redo my day" does the same when today's new plan has its own Gym, because it can only use today. Undo brings it back. Should such a block be allowed as a second one that day, or move to another day?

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
- Prompt 73, faults in the daily review: see section 7. `df08594`, `3da43cf`, `820e3ff`, `437a07f`, `b88b968`, `4154c2e`.
- Prompt 74, moving a block no longer needs the columns with the actual times: `3923185`. It is not certain that your database has them. Without them every drag, edit and Undo would have failed since Prompt 70. 14 new tests.

## 4. Not done

- Task 3 left `goal-scheduler.ts` on the server's clock, because changing it would move where the planner puts blocks. The daily AI limits still reset at midnight UTC.
- Task 6 warnings left, because the files are unused: `goal-interpret.tsx`, `habit-stacks.tsx`, `habit-stack-tile.tsx` (2), `undo-toast.tsx`, `real-time-indicator.tsx`.
- Task 5 left about 20 silent writes alone, all in routes and files nothing uses (see the dead code list): `ai/translate`, `deviation`, `goals/execute`, `goals/generate-strategy`, `habit-stacks/assist`, `habit-stacks/[id]/complete`, `routines/apply-to-calendar`, `week-service.ts`, `session-manager.ts`, `operation-logger.ts`, `optimization-service.ts`, and `applyPatch` in `calendar-engine.ts`.
- The first plan after onboarding assumes the commitments are on the calendar. If only that step fails, it is logged and the next planned week repairs it.
- Saying "undo" when the newest change can't be undone still stops there and says why. It does not go on to an older change, because that would be a guess.
- Dragging a block on the calendar works, but the block stays put until you let go. It was like that before this work. Fixed in Prompt 85 (section 15).
- The "Locked" button on a block does nothing: the change is not saved. Found while doing Prompt 70; it is older. Fixing it would also lock every block that is edited by hand, because the app sends "locked" with each edit.
- "Next Friday" said on a Thursday means tomorrow, not the week after. Also not new.

## 5. Final results

On `chore/unattended-sweep`, 25 Dec 2026, after Prompts 73 and 74. `npm test`:

```
Test Suites: 58 passed, 58 total
Tests:       1027 passed, 1027 total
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

## 7. Daily review

### What was built (Prompts 70 to 72)

- Review now opens on **Day**: yesterday's figures, wins, losses, and the blocks that did not happen, each with Yes or No. **Week** is the weekly review, with a new "Day by day" card.
- In the morning a card asks you to open yesterday's review. "Not now" keeps it away until you open the app again. Opening the review ends it on every device.
- "Reschedule with Donna" gives a plan for the next seven days. "Do it" moves the blocks, and Undo puts them back exactly.
- Planning a week or a day keeps what you rescheduled, and tells you if something no longer fits.
- No AI is used in any of this.

### What was found and fixed (Prompt 73)

A reviewer that had not seen the code checked every point of the three prompts. I then went through the prompt's list in Chromium.

- **Undo could wipe finished work.** You rescheduled Gym, did it, and then tapped Undo: it went back to "missed". Undo now leaves it and says so.
- **"Re-optimize" on Home deleted rescheduled blocks** without a word. It now plans around them.
- **A plan from before midnight could be carried out after it**, into the past. Only with a bedtime after midnight. It is now refused.
- **Undo of a planned week lost a "missed" mark** in two rare cases.
- **If your hours could not be read, default ones were used**, and a block could be called "no room" and removed. Now it stops with an error and nothing changes.
- **The app did not load at all when the browser blocks storage.** My own fault, from the lint work in Prompt 58 (`d470fa5`).
- The morning card could say "the other one" about a different block. It could also show the previous day for a moment after a night in the background.
- The message after planning in the weekly review missed its first date: "(–Jan 3)".

### What was left, and why

- One body block a day: see section 1. It is a rule from Prompts 70 and 72.
- Missed blocks of a paused or archived goal are still offered. You choose per block, so nothing moves by itself. The prompts do not say.
- The card does not appear by itself at 06:00 while the app is open. It comes the next time you open it, or after 30 minutes away, as Prompt 71 says.
- "I'm behind" does not mark what it moves as rescheduled, so planning the week again clears those as before.
- If "I did this" is saved but the figures cannot be loaded again, the old ones stay until you come back to the page.
- The weekly card is not checked again in an app that stays open from Sunday to Monday. It was like that before.
- A session can be missing from next week's copy if you deleted the rescheduled block, or put another goal at its old time.
- On a day that has sleep or meals on the calendar, Home's "Re-optimize" is probably refused altogether, because it tries to delete those. Read in the code, not tried. It is older than this work.
- For the streak the app reads up to 400 days of blocks in one go. The database returns 1,000 rows at most by default, so a long history may be cut off. Suspected, not checked.

### Try this by hand

1. In the morning, open the app: the card should be there. Tap "Not now", go to another page, then reload.
2. Open the review, choose Yes for two blocks, tap "Reschedule with Donna", then "Do it". Look at the calendar, then Undo.
3. Do it again without Undo, and plan the week: in the weekly review on a Monday, with "Redo my week", and with Plan Week. Your two blocks should still be there.
4. Mark a rescheduled block as done and tap Undo in the chat. It should refuse.
5. On your phone: the Review button at the top, and the card above the bottom bar.

Tested with a made-up backend in Chromium only: not in Safari, on a real phone or with your account.

To see all this: Ctrl+C in the terminal where PlannrAI runs, then `npm run build && npm start -- -p 3456`.

## 8. Calendar themes

### What was built (Prompt 75, 25 Dec 2026)

- The palette button in the calendar's bar opens a panel with the default look and the coach's seven colours, each as a gradient or a solid colour. Settings links to it.
- In a theme every block has the same background and border. Only the colour of the title says what kind of block it is. The background stays in place while the blocks scroll over it.
- The choice is saved on your account, next to the coach's theme and name. The three do not overwrite each other.
- The default is the first choice. Apart from the new button it looks as before.
- On a phone, a theme also keeps the hours in place, and the blocks under the names of their days, when you scroll sideways.

After Prompt 76: `npm test`: 1126 passed, 61 suites. `tsc --noEmit`: clean. The production build succeeds, made in a copy of the repo so that the running app was not disturbed. In the browser: 1,368 checks of all 14 looks, light and dark, Day and Week, at 1440, 1024, 768 and 390px, and 348 of everything else in the calendar. None failed. The lowest contrast of text is 5.21; 4.5 is needed. With 65 blocks in a week, scrolling and dragging in a theme are as smooth as in the default or smoother, also with the processor slowed 4 times.

### What was found and fixed (Prompt 76)

- **The last theme could get lost.** You chose one, then another while the first was still being sent, and closed the page. On the next visit the first one was back. This also happened with the coach's theme.
- A theme chosen offline waited for your next visit to be saved. Now it is saved when the connection is back, also for the coach.
- With "reduce motion" on, the ghosts of a plan were see-through in a theme.
- In Day view, today had a slightly different shade from the other days. The tint is now only for today's column in Week.
- The text of a block shorter than 15 minutes showed through the block after it, in a theme.
- After opening the panel from Settings, the address could turn back into `?panel=theme`, so that a refresh opened it again. Also for the coach.

No approved colour was changed.

### Found in today's calendar, and left

These are in the default look too, and were there before:

- On a phone the bottom bar covers "Delete Block" in the details of a block. With a theme there is room for it.
- On a phone, scrolling sideways lets blocks show beside the names of the days, and the hours slide off. With a theme both stay in place.
- The month picker is see-through and lies behind the names of the days. With a theme it does not.
- A block you drag hardly moves with the mouse. Only the place where it will land lights up. It does land there. Fixed in Prompt 85 (section 15).
- Moving a block by hand has no Undo. The button is only for plans.
- The coach page also takes questions out of its address (from a button on another page). A refresh by the router could put them back in the same way as the panel. Read in the code, not tried, and left: it decides whether a question is asked twice.

Left in the themes: if it takes more than 1.5 seconds to find out who is signed in, for instance offline, the default can show for a moment. On a very small phone (360 by 640) little of the calendar is left above the open panel.

### Try this by hand

1. Choose Ocean in the calendar, scroll in Day and Week, and switch between light and dark.
2. Drag a block, open its details, and use Plan Week.
3. Change the coach's theme, then reload the calendar: each should keep its own.
4. On your phone: open the panel, and scroll a week sideways.
5. Choose a theme, a second later another one, and close the tab at once. The last one should be there when you come back.

Tested with a made-up backend in Chromium only: not in Safari, on a real phone or with your account.

## 9. Goal priority

### What was built (Prompt 77, 27 Dec 2026)

- A goal's priority is shown as three small blocks: one filled is low, two is medium, three is high. They are on the goal's card, in the New Goal window, in front of the name in the calendar, and beside what was missed in the daily and weekly review.
- On the Goals page the most important goals come first. While a card is open nothing moves; the goal slides to its new place when you close it.
- In the calendar, a block you point at is no longer cut off at the edges when it grows.

`npm test`: 1126 passed before, 1151 after. `tsc --noEmit` is clean and the production build succeeds (in a copy of the repo).

### What was found

- A paused goal's line had a colour that did not exist. Fixed.
- One very long word made the review cards wider than a phone. Fixed.
- The daily review did not load everything it needed for the colours. A goal made in the New Goal window is saved with only a category, not a pillar, so the reviews now read both. How goals are saved is unchanged.
- Left: the glow of the progress bar never shows, and on a tablet with the sidebar open the "View" button on a goal is cut off. Both are older.
- If two goals have the same name but another priority or pillar, a review shows both.

### Try this by hand

1. Open a goal, change its priority and close it. It should slide to its new place.
2. Make a goal in the New Goal window and choose a priority on your phone.
3. In the calendar, point at blocks at the left, right, top and bottom edge, in Day and Week.
4. Open the daily and the weekly review after missing something.

## 10. The wipe

### What was built (Prompt 78, 27 Dec 2026)

- When you change the look, the new one spreads over the old one in a circle from the button you tapped, in 0.6 seconds. This works for Light, Dark and System in Settings, and for every choice of theme for the coach and the calendar.
- No wipe when nothing changes, for the Dim slider, for a picture you just picked or removed, when the app opens, or when your computer changes to dark by itself.
- In an older browser, or with "reduce motion" on, the look changes at once, as before.
- If the browser is not ready for the wipe after half a second, the look also changes at once.

`npm test`: 1151 passed before, 1171 after. `tsc --noEmit` is clean and the production build succeeds.

### What was found

- **Quick taps could lose the last choice.** Chrome can wait 4 seconds before a wipe that starts in the same moment as the last one ends. Fixed. Five quick taps now end on the fifth, in Chromium, Firefox and WebKit, and what is saved is what you see.
- One thing differs from the prompt: the light or dark class is set by the wipe itself, not in a layout effect. That would have shown dark for a moment on loading.
- A block's details and the theme panel cannot be open together: opening one closes the other. So a wipe with a block open could not be tested.
- While the circle grows, the page does not know where your mouse is. A button under it loses its hover colour for that moment.
- In 270 wipes in Chromium, frozen halfway and compared point by point, everything was either the old or the new look. A few points on rounded corners differ by a shade in the very first picture.
- With 65 blocks and the processor slowed 4 times, the page stands still for about 72 ms before the circle starts, 86 ms at most. After that it runs at about 60 frames a second.
- **Firefox is not settled.** The circle is there, but in videos of the test version some frames were blank. The same happens with your approved example, and on a simple page without a circle, so it is probably the test version. The real Firefox is not on this computer.
- WebKit, the engine of Safari, shows the circle correctly. Text is drawn slightly differently while it grows.

### Try this by hand

1. In Settings, switch between Light and Dark.
2. In the calendar and at the coach, tap several colours quickly. The last one should stay.
3. Do both on your phone, and in Safari.
4. If you use Firefox, look for flickering during the circle.

Tested with a made-up backend: not in the real Safari or Firefox, on a real phone or with your account.

## 11. On a phone

### The frame and the menu (Prompt 79, 27 Dec 2026)

- **The app fits the screen.** On an iPhone it was made as tall as the screen without Safari's bars, so more than you can see. Now it is exactly as tall as what you see, the logo stays below the clock, and only the content scrolls.
- **The bottom bar is only on Home**, with names under the icons and Review in it. On every other page the button at the top left opens a menu of frosted glass that grows out of the button. Both reviews are in it. A dot shows when yesterday's review is waiting.
- **No search any more:** not in the top bar, not with Cmd+K, and not in Mindspace. The Vault button is still there.
- **"Upgrade to Pro" is hidden, not deleted.** `PRO_ENABLED` in `src/lib/featureFlags.ts` brings it all back. Both ways were tried. While it is off, the "Strategy" buttons on a goal are hidden too, because they could not be used.

What was found:

- The text in the menu has a contrast of at least 4.85 over every page and theme, light and dark; 4.5 is needed.
- Two old files that nothing used, with a second menu and an old calendar frame, were deleted.
- From 768px up only the search and Pro are gone. One side effect: a goal's name has more room at 768px.

### The calendar (Prompt 80, 27 Dec 2026)

Hours that can be seen at once, the same in Day and Week:

| Screen | Before | Now |
| --- | --- | --- |
| 390x664, an iPhone in Safari | 2.3 | 8.4 |
| 390x844, from the home screen | 3.8 | 11.2 |

- **Day, Week, Optimize and Plan Week are at the very top**, and one thin line under it has the date, Today, the theme and add. Export is under the month that opens from the date. Both bars take the colours of the theme.
- **The line with the day is glass**, and says how much is done. Its text has a contrast of at least 4.9 over every theme.
- **Blocks show what fits**: name and time, only the name, or one small line for 15 minutes. Nothing overlaps or is cut through, down to 5 minutes.
- **Week opens at today and now.** Changing between Day and Week keeps the time of day. "Today" always goes to now.
- **A tap on an empty hour takes the quarter you tapped**, so 14:30 and not 14:00. The + is in the middle of the hour, so a tap on it gives half past.
- **Dragging is slower near the edge** on a phone. It shot to the end of the day before.
- **Adding and changing a block stays above the keyboard.** This was tried with a made-up keyboard, not a real one.

From 768px up 48 pictures and 36 drags are the same as before.

A long block dragged on a laptop could land too late. That was left here, and is fixed in Prompt 84 (section 14).

One change does count for a laptop too: adding a block at 23:00 filled in "24:00" as its end, which is not a time. It is 23:59 now.

### The other pages (Prompt 81, 27 Dec 2026)

Length of a page at 390x664, with the same made-up data:

| Page | Before | Now |
| --- | --- | --- |
| Home | 3198 | 1463 |
| Settings | 5050 | 3864 |
| Goals | 844 | 664 |
| A goal, both reviews | 672 to 752 | fit without scrolling |

- **One set of sizes** for text, edges and cards on every page. Nothing is under 11px except the names in the bar, fields are 16px so that an iPhone does not zoom in, and whatever is tapped has at least 44px.
- **Home** shows the start of the day without scrolling. The small cards are one row that goes sideways.
- **Mindspace:** the notes have 72% of the screen. The field is one line until it is tapped. A note opens over the whole screen.
- **The coach** ends above the keyboard: field, last message and the bar at the top all stay in sight. So does Mindspace.
- **Goals, the reviews, Settings, login and onboarding** have lower cards and rows, and their main buttons stay in reach. On the front page the five icons no longer leave the screen.
- A block of 10 minutes or less in the calendar no longer has a name in it. It was 7.5px high, which nobody can read. A tap still opens it.

Checked with made-up data (much, little, none, very long names), light and dark, at 360x640, 390x664 and 430x932, and once in WebKit. From 768px up the pages look as before, except for the search and Upgrade to Pro that Prompt 79 removed.

Try this on your iPhone, since a real keyboard cannot be tested here:

1. Open the coach and tap the field. It should sit right on the keyboard, with the last message above it.
2. Write five lines, then turn the phone sideways and back.
3. In Mindspace, tap the field and add a note. Save and Cancel should be above the keyboard.
4. Change a time in Settings.

Found here, and fixed in Prompt 84 (section 14): a note in Mindspace that shot to the last column, "0mcouldn't" in the weekly review, and "undefined" in Settings.

## 12. Hold, toggles, pill and sliders

### What was built (Prompt 82, 27 Dec 2026)

- **Clearing the schedule and deleting the account are held down**, for 1.8 and 3 seconds. That is the only confirmation. "Yes, Clear", Cancel and typing "delete" are gone. The server still gets `confirm: 'delete'`.
- **Toggles stretch** while they slide, and turn back from where they are.
- **The laptop's menu has one pill** that travels to the next page as soon as you click. Its front edge goes first.
- **Days and minutes slide smoothly** and land on a whole day or a multiple of 5. The number swings in a bubble above the knob. This is in a goal, in New Goal, in onboarding and in habit stacks. Habit stacks are on no page at the moment.
- **The arrow keys now save** on a goal's sliders. They changed the number before, but it was never saved.

### What was checked

- **Hold:** 262 checks with mouse, finger and keyboard, against a made-up backend. A tap, letting go at half and at nine tenths, leaving with the finger, a second finger, scrolling, another window and a page that hangs send nothing. A full hold sends exactly one request. On a phone 4 times slower it took 1.81 and 3.01 seconds.
- **Sliders:** 486 checks. Every value that was shown or saved was a real one, and each slide saved once.
- **Toggles:** 22 checks. **Pill:** 60 checks; from Home to Review takes 0.55 seconds, also 4 times slower.
- All four also in WebKit with a mouse.

### Good to know

- A goal with more than 180 minutes a day keeps its minutes if you only change its days. If you move the minutes, they go to 180 at most.
- The two sliders in a goal need about 40px more height each, so that the bubble does not cover the label.
- Overwhelm Mode in Settings opens the coach at once, as before, so its toggle is only seen for a moment.

### Other places that ask "are you sure", left as they are

- Deleting a note in Mindspace or a commitment in Settings does not ask at all. That was so before.
- Deleting a goal, in `src/hooks/use-goals-manager.ts`
- Deleting a chat with the coach, in `src/components/coach/CoachChat.tsx`
- The coach's own window before a large change, in `src/components/coach/ConfirmationModal.tsx`

### Try this by hand

1. In Settings, hold "Hold to clear schedule" halfway and let go. It drains, and nothing happens.
2. **Do not hold the account button to the end with your real account.** There is no second question.
3. Open a goal and slide the minutes quickly from side to side.
4. On a laptop, click from Home to Review.

## 13. Loading, and the check of 79 to 82

### What was built (Prompt 83, 27 Dec 2026)

- **Every page shows its own outline while it loads.** The outline is made of the real parts with made-up content, so the two cannot drift apart. This also happens right after a tap on a page you have not opened yet.
- **The page fades in over the outline in a quarter of a second.** Answers within 150ms show no outline. One that is shown stays at least 300ms, so nothing flickers.
- **It never loads for ever.** When loading fails, or after 15 seconds, there is a message with "Try again". A refresh keeps what is already there.
- **Buttons that are busy keep their size** and say what they do, such as "Saving…". Nothing turns any more.
- The special ones stay: Home's start screen, "Analyzing Your Week", the ghosts while a week is planned, the coach's dots.

### Layout shift

Measured on every page, with answers after 100ms and 2 seconds, on a phone and a laptop, light and dark. The limit was 0.02.

| Page | Shift |
| --- | --- |
| Home, Calendar, Goals, one goal, Mindspace, Coach, Settings, daily review, history | 0 |
| Weekly review, on a phone | 0.011 |
| Weekly review, on a laptop | 0 |

The written summary in the weekly review can be shorter or longer than its outline, since nobody knows how much the AI will write. On both screens it is below what you see at first.

### What was wrong, and is fixed

- **"Try again" did nothing after a request that hung.** It waited for the same stuck request, up to 90 seconds. Now it sends a new one after 10 seconds.
- **Home made up an empty day when loading failed**, and the weekly review said "No data". Both now say that it failed.
- **A menu that was open while the phone was turned** left a page that did not react. "Back" with the menu open had a similar problem.
- The notices on Home have their button beside the text. The one with two buttons does not fit and still uses two lines.
- On a phone on its side, New Goal, the plan windows and adding a block can be scrolled, and the coach stays above the keyboard.
- Three small texts ignored their larger size on a phone, and the menu's icon still moved with reduced motion.
- The review card no longer covers a page with a long text that you have not saved.

A fresh look by a second reader found eight points in 79 to 82. Six are fixed. Two are left:

- **Mindspace with the phone on its side** leaves the keyboard to Safari. Doing it ourselves pushed the field out of sight.
- **A goal with more than 180 minutes** keeps its minutes when you only change its days (see section 12).

### Turning circles that are left

`animate-spin` is still used on Home's start screen, on purpose. All others, and every `Loader2`, are in parts that no page shows: `next-move`, `ai-insight-card`, `habit-stacks` and its windows, `ai-suggestion-chip`, `deviation-classifier`, `status-panel`, `context-debugger`, `goal-strategy-modal`, `strategy-option-card` and `SimpleGlobe`. Nobody can see them, so they were not changed.

### What was checked

- `npm test`: 1171 passed before Prompt 79, 1224 now. `tsc --noEmit`: clean. Production build: ok, in a copy.
- In a browser against a made-up backend: pages with slow answers 176 checks, with answers that never come or fail 180 in light, and the same in dark. The menu, turning, scrolling to the end and small screens 66, windows on a phone on its side 30.
- The checks of Prompts 79 to 82 were run again and pass. Two of the 264 for holding a button still say "failed": the test reads "Clearing…" after the answer has already come. Measured apart, the text is there exactly as long as the request takes.
- With the processor 4 times slower, the longest picture while the menu opens over the calendar takes 34ms, so the blur stayed as it was.
- The wipe with the menu open, and with the bubble showing: both stay in place.
- Also in WebKit, the engine of Safari: 44 checks with slow answers pass, and 60 of 62 of going through the app. The other two are a notice at 320px that needs one more line there; nothing is cut off.

### Older things that were found, and left

- **Forgot, reset and set password: the button can be pressed twice** while it is working. `GlassButton` lets `disabled={false}` win over "loading".
- Orange and green text on Home's banners, and "Weekly Review Notes", are hard to read in light mode.
- The review card can lie over "Unsaved changes" in Settings.
- "Recur Weekly?", "Locked?" and the button that folds the sidebar have no name for a screen reader.
- The window for the end of the day does not keep clear of the iPhone's home line.
- On a phone on its side, the space beside the camera is not kept free.
- The page for one day in the history says "under construction" when there is data.

## 14. Small bugs

Prompt 84, 27 Dec 2026. Each one was first made to happen in the old version, then fixed.

- **A dragged block lands where its upper edge is**, to the nearest quarter of an hour, on every screen. The hour that lights up is the one it will start in. Before, a block of 2 hours let go at 14:15 went to 15:00.
- **A block dropped at the end of the day keeps its length.** It was cut off at 23:59 before. Now it starts as late as it still fits, so 2 hours start at 21:45 at the latest.
- **The bar on a goal shows this week only**, Monday to Sunday in your time zone, counted as the weekly review does. If that cannot be read, the bar is left out. The total is still on the goal's own page.
- **Settings shows what the planner uses** when nothing was ever saved, and does not save it. A saved value that is not on the list, such as 20 minutes, is shown as it is. The planner's values are the same as in `DEFAULT_PREFERENCES`, unless your profile has its own from the first setup; then that one is shown.
- **The missing space** in the weekly review was lost in the build, as expected. The same happened in two more places: the message when goals do not load, and the window before changes are applied. A notice about 0 minutes is no longer shown.
- **Mindspace moves about one column at a time**: 1.4 seconds for one on a phone, where all five went by in half a second before.
- **A held note had a second problem on a laptop.** It was drawn 256px to the right of the mouse and 128px below it, so it often landed in a wrong column. Now it is under the mouse, and goes to the column it covers most.

### What was checked

- `npm test`: 1224 passed before, 1285 now. `tsc --noEmit`: clean. Production build: ok, in a copy.
- In a browser with a made-up backend: 112 checks of these five, all pass. The old version failed them in all five places.
- The older checks of dragging on a phone (100) and of the toggles in Settings (22) were run once more, and pass.

### Found, and left

All four points that stood here are done since Prompt 85, see section 15: meals per day, the meal times shown in Settings, the order of notes, and the block that did not move while it was dragged.

## 15. Settings and dragging

Prompt 85, 27 Dec 2026. Each one was first made to happen in the old version, then fixed. No migration, and no saved data was changed.

- **Meals, meal times and the morning routine from Settings count.** What is saved in Settings comes first, then the first setup, then the default. The planner, planning a single day, the Goals page, Donna and Settings itself all read them in one place: `src/lib/calendar/day-settings.ts`.
- **Meal by meal.** If only lunch has a saved time, the others keep the planner's own. Both ways in which times were saved are read.
- **"None" for the morning routine or winding down means none.** Before, 0 was taken for "not set".
- **After a change of meals, Home offers to redo the week.** The calendar does not change by itself. Planning again removes the old meals, and none is there twice. A finished meal stays.
- **A new order of notes shows at once.** If it cannot be saved, the notes go back and a message says so.
- **A dragged block moves with the mouse or finger**, a little see-through and above everything. Its old place stays marked faintly. Let go, it goes straight to its new place, or back when it was outside or could not be saved. Inside the calendar it lands as in section 14.
- **Outside now also means above and below the calendar.** The hours that are scrolled away go on there, so a block let go over the top bar went to an early hour.

### Two more that were found, and fixed

- **A bedtime after midnight gave an empty week.** With 01:00 and 30 minutes of winding down, no goal and no meal was planned.
- **Opening Settings for the first time saved the plain defaults**, over what the first setup had. Now it saves what already counted.

### What was checked

- `npm test`: 1285 passed before, 1338 now. `tsc --noEmit`: clean. Production build: ok, in a copy.
- One existing test was changed: `goals-this-week.test.ts` got an empty `profile_preferences` table, because the Goals page now reads it. What it checks is the same.
- In a browser with a made-up backend: 292 checks of dragging (Day and Week at 1440px, touch at 390px, the default look and one theme), and 12 of changing meals, planning again and moving notes. All pass.
- The checks of section 14 and the older ones of dragging (100) and toggles (22) were run again, and pass.

### Found, and left

- **Sleep, buffer and the weekend** were already read in the right order by the planner, and are unchanged there. Donna read sleep and winding down from the first setup only; she now reads the same as the planner.
- Home reads sleep from the profile only. Settings keeps both the same, but a bedtime changed by Donna is not seen there.
- When Donna changes a setting herself, Home does not offer to redo the week.
- The Goals page also counts commitments that are switched off, the planner does not.

## 16. Keyboard and calm calendar

Prompt 86, 29 and 30 Dec 2026. Only below 768px.

### What was built

- **The coach has one bar**, with the menu, her name, the look and the chats. The cards above the text field are one line.
- **The background goes down behind the keyboard**, for a solid colour, a gradient and your own picture. When the keyboard opens or closes, the chat and the text field move together, once.
- **No plus signs in the calendar.** A tap on an empty hour does nothing. An empty day says "Nothing planned today" with a button to Donna.
- **Calmer blocks.** No lock, no "body" or "mind", no word "travel", no scrollbars. In Week only the start, in Day "9:00 to 11:00". Names are a little larger and are not broken in the middle of a word. Travel time is a see-through strip around its block.
- **The line for now** passes behind the text of a block. Its time stands in the column of hours.
- **A long press on a fixed block shakes it a little**, but not with reduced motion. Its details say that it cannot be dragged.

### What was checked

- `npm test`: 1341 passed (1338 before). `tsc --noEmit`: clean. Production build: ok, in a copy.
- In a browser with a made-up backend: 944 checks of the coach and 232 of the calendar in Chromium, 944 and 224 in WebKit. All pass. Dragging (100, 292 and 48) and the keyboard in the coach and Mindspace (210) were run again and pass, after the tests were told how to find an hour without a plus.
- At 768 and 1440 the coach is the same. The calendar differs by no more than the old version does from itself, because of its moving dots. The plus signs are there, and a click on one opens the same window as before.
- **The real keyboard of an iPhone cannot be tested here**, only one made up for the test.

### Try this on your iPhone

1. Coach: tap the text field, type five lines, close the keyboard. Nothing should jump, and no plain strip should show above the keyboard.
2. Do it again after scrolling up in a long chat: you should stay where you were.
3. Calendar, Day and Week: is every name readable? Tap a block for the rest. Hold a meal or a class: it shakes.

## 17. The whole screen

Prompt 87, 30 Dec 2026. Only below 768px.

### What was built

- **No black strips.** The bar at the top is one solid colour, goes up behind the clock and is pinned there. Each page ends in one plain colour, and its gradient, picture or ribbons run into that over the last 80px. Safari shows that colour behind its buttons. In the calendar and the coach both are the theme's.
- **One place sets the colour**: `ScreenEnd` in `src/components/navigation/phone-bar.tsx`, and "The edges of a phone" in `globals.css`. It changes with the theme, with light and dark and with the wipe, and is taken back when the page is left.
- **The closed menu left a see-through layer over the whole screen**, from which Safari could take its colour. It is gone now while the menu is closed.
- **From the home screen** the background goes to all four edges and does not run out. The bar on Home sits just above the white line.
- **From the home screen, someone who is signed in lands in the app.** An app that is installed already keeps its old start, so the front page sends them on. A new one starts at `/app`.
- **Home, Goals, one goal, both reviews and Settings scroll the page itself**, so that they pass behind Safari's buttons and those get smaller. "Back" returns to where you were. Nothing scrolls behind an open menu or window. It is one commit, `8df712c`, and can be taken back by itself.
- **`/edge-test.html`** shows six variants, to find out what an iPhone does with the calendar and the coach.

### Good to know

- In light mode from the home screen there is a dark strip behind the clock. iOS always writes it in white there, and on a light bar it could not be read. Without the strip, the status bar would have to change to another style, and the app would no longer go up behind it.
- The default calendar in light mode is now the same colour everywhere. Before, it changed a little below the first screen when you scrolled.

### What was checked

- `npm test`: 1341 passed. `tsc --noEmit`: clean. Production build: ok, in a copy.
- In a browser with a made-up backend, at 390x844 and 375x667, light and dark, with insets of 0 and of 59 and 34: on each page the bar, the body and the lowest row of the background are the same colour, in all seven themes, gradient and solid. The largest difference is 1 of 255.
- Long pages: each to its end, back and forth, "back", an open menu, an open window, a wipe while scrolled. Chromium and WebKit.
- Run again, and passed: the menu (175), the coach with a keyboard (944), the wipe, the calendar (232), dragging, toggles, loading (176) and everything behind a tap (141).
- At 768 and 1440 every page is the same as before, pixel by pixel. The calendar differs by no more than the old version does from itself, because of its moving dots.
- **Safari's own strips cannot be seen here.** What it does with these colours comes from other people's measurements.

### Try this on your iPhone

1. Open `/edge-test.html`, tap Next through the six numbers, and note which show colours behind the clock and behind the buttons. In one of them, tap the text field too.
2. In Safari: Home, Goals, Settings. Is there no black strip, and do the buttons get smaller while you scroll? Can the last item be scrolled clear of them?
3. Remove the app from the home screen, add it again, and open it. Does it start in the app, and does it fill the screen? Look at the clock in light mode.

## 18. Smooth

Prompt 88, 30 Dec 2026. **All of this was measured on a computer that was slowed down. A computer that is slowed down is not an iPhone.**

### What was built

- **The heartbeat** in the weekly review is painted once. A window with soft edges moves over it, and the line inside moves the other way. Colours, glow, height and speed are as they were. Its ends fade out now, where they were round and hard, as in the reference.
- **What moves is painted once everywhere**: the drifting colours behind the pages, the glow of the loading screen, the small dot on Home. The bars that show a share slide in and are no longer stretched. Changing a step at the start is a fade with a small movement, without the blur.
- **The front page**: the sky, the orbits and the star are moved by the browser itself and no longer by the page. Out of sight, the orbits and the star stand still.
- **Less glass on a phone.** What lies on a page or in a window has no blur of its own any more. What a page scrolls under keeps one, 16 instead of 26 px. The open menu keeps its 26, or one of its words would be hard to read over the gold theme.
- **The blocks in the calendar blur nothing any more**, on the laptop too. They let nothing through, so it could not be seen, but it was worked out for each of them. A week with 163 blocks went from 46 to 60 pictures/s at 1440 wide.
- **Day and Week** in the calendar change in small pieces.

### Before and after

390x844 at three times the density, production build, processor four times slower, 4 seconds each. "Paint" is the share of the time in which one core paints.

| Animation | Pictures/s before | after | Longest gap before | after | Paint before | after |
| --- | --- | --- | --- | --- | --- | --- |
| Heartbeat | 48 | 60 | 27 ms | 19 ms | 102% | 1% |
| Start of Home | 60 | 60 | 30 | 19 | 1% | 1% |
| Home, scrolling | 60 | 60 | 25 | 21 | 2% | 0% |
| Goals, scrolling | 60 | 60 | 23 | 23 | 0% | 0% |
| Weekly review, scrolling | 60 | 60 | 24 | 23 | 0% | 0% |
| Settings, scrolling | 60 | 60 | 24 | 23 | 0% | 1% |
| Notes, sideways | 60 | 60 | 22 | 23 | 0% | 0% |
| Menu | 60 | 60 | 20 | 20 | 8% | 7% |
| Light and dark (the wipe) | 58 | 58 | 56 | 56 | 4% | 4% |
| Day and Week | 60 | 60 | 33 | 19 to 32 | 6% | 9% |
| Toggles | 60 | 60 | 21 | 23 | 5% | 5% |
| Holding a button | 60 | 60 | 19 | 18 | 2% | 1% |
| Sliders | 60 | 60 | 26 | 32 | 3% | 2% |
| Opening a goal | 59 | 60 | 33 | 34 | 8% | 8% |
| Outlines while loading | 60 | 60 | 19 | 19 | 3% | 3% |
| Calendar, scrolling, with a theme | 60 | 60 | 23 | 23 | 0% | 0% |
| Calendar, scrolling, without | 60 | 60 | 24 | 24 | 2% | 1% |
| Calendar, week sideways | 60 | 60 | 24 | 24 | 1% | 2% |
| Dragging a block | 60 | 60 | 22 | 19 | 3% | 4% |
| Coach, typing dots | 57 | 58 | 86 | 69 | 0% | 0% |
| Coach, scrolling | 60 | 60 | 22 | 23 | 0% | 0% |
| Planning a week | 60 | 60 | 19 | 19 | 1% | 1% |
| Opening a window | 60 | 59 | 34 | 23 | 7% | 8% |
| Front page | 60 | 60 | 19 | 20 | 14% | 2% |

Differences of a few milliseconds or percent are noise: only the heartbeat, the front page and Day and Week really changed here. The changes to the glass and the drifting colours do not show in this table. They are there for the graphics chip of a phone, which this test cannot load.

- **The heartbeat was measured with a dot that keeps moving.** Without it there is a gap of half a second in each round, because the light is off the screen then and nothing has to be drawn.
- **The gap of the wipe** is one moment before it starts: the browser takes a picture of the whole page. It cannot be made shorter from here.
- **The gap of the typing dots** is not a stutter: for a moment none of them changes.

### What stayed

- The shimmer over the outlines is still painted for each picture. Making it a layer that moves would need one three screens wide, which costs an iPhone more memory than it saves.
- Opening a goal still changes its height, so the cards below are placed anew each time. It stays at 60.
- The sky on the front page drifts to and fro over 128 px, and no longer for ever in one direction. The speed is the same.
- Tasks over 50 ms: Home and both reviews have none when they start. The calendar has one of 65 ms, the first drawing of its hours; splitting that would mean rebuilding the grid. The two of 50 to 73 ms when changing between Day and Week are gone.

### What was checked

- `npm test`: 1341 passed. `tsc --noEmit`: clean. Production build: ok, in a copy.
- The heartbeat at six moments next to the old one, light and dark, at 390 and 1440, and with reduced motion, where the line is lit and stands still.
- Every page before and after, light and dark at 390, dark at 1440, with all animations at the same moment. The laptop is the same, apart from the calendar, where the edges and text of blocks can lie up to half a pixel off. On the phone only the edges of cards and blocks differ, by less than a pixel.
- Run again, and passed: the calendar (232), the coach (944), the menu (175), toggles (22), dragging and long pages (112, 100, 292), the wipe (34 and 350), the colours at the edges, everything behind a tap (141).

### Try this on your iPhone

Turn off Low Power Mode first: it halves the number of pictures. The heartbeat in the weekly review and the other animations should run smoothly. If one stutters, note which one and on which page.

## 19. Previews in the menu

Prompt 89, 30 Dec 2026. Only on a computer with a mouse. A phone does not load any of it.

### What was built

- **Rest the mouse on a word in the menu** for 220 ms and a small picture of that page grows out of it. On to the next word, the same panel glides there. It shrinks back when you leave the menu, click, scroll or press Escape.
- **A page you have been to shows how you left it**, from its top. The copy is made when the browser has nothing to do: 1.5 seconds after a page opened, and again when the mouse goes into the menu. It took 5.4 ms for a full week in the calendar with 2,721 elements. After 8 ms it stops and leaves out the rest.
- **A page you have not been to shows its outline**, with its name. Goals already has the names of your goals.
- **A preview is only a picture.** It never opens the page and asks the server for nothing: 0 requests while hovering over all words.
- Copies are only in memory. They go away on signing out, when another account signs in, when the date changes, and when you change between light and dark.

### Chosen

- Review shows the daily review, since that is where the word leads.
- With the menu folded, the browser's own tooltip is gone from every word that has a preview. The page that is open keeps it, because it has no preview.
- A copied field keeps what was typed in it, but never a password.

### Also changed

- The daily review showed its outline without its tabs and its frame while it loaded, and that outline asked the server for a day in January. Both are put right.

### What was checked

- `npm test`: 1347 passed (6 new). `tsc --noEmit`: clean. Production build: ok, in a copy.
- 450 checks in a browser with a made-up backend, at 1280, 1440 and 1440x640, light and dark, menu open and folded: every word, moving quickly over all of them, a click while it grows, the lowest one near the edge, leaving, scrolling, Escape. With reduced motion it only fades. At 390 wide nothing is there.
- Over a calendar with 163 blocks the panel grows, glides and shrinks at 58 to 60 pictures/s. The longest gap was 32 ms.

### Try this

Rest the mouse on Goals for a moment. Open Goals, go back Home, and do it again: now you see the page as you left it.

## 20. Get Started goes into the logo, and Home comes out of it

Prompt 90, 30 Dec 2026.

### What was built

- **One logo**, drawn in the page itself: in the middle of the rotating symbols, on the sign-in card (in place of the orange star), and on the screen in between. It is in the first HTML everywhere.
- **The front page zooms out** in 1.5 seconds, once per visit. Any scroll, key or press ends it, and the press still counts. Without JavaScript the page is complete.
- **Both Get Started buttons** pull the page into the logo. Further down the page the logo comes from above to get it. A new tab with cmd-click works as before.
- **The logo stays** until the next page is there, in a layer that outlives the pages. After 8 seconds there is a message with **Try again** under it.
- **Signed in**: straight to Home, which comes out of the logo. **Not signed in**: the card comes out of it and goes back in after a successful sign-in. A wrong password moves nothing. Onboarding and "verify your email" fade in.
- **Opening `/app`** starts with the logo, at least 0.6 seconds. The screen with "PLANNRAI OS" is gone.
- **Going to Home from the menu** shows the last day you saw at once, or an outline the first time. No loading screen any more.

### Chosen

- After signing in, the app opens without loading everything anew, so the logo cannot blink. The exception: if anything of an account was open in that tab before, or the browser still had an old session, it does load anew, so that nothing of one account is left for another.
- With the light theme the ground goes from the dark front page to the light app while the logo waits. That is the moment the page behind it changes.
- During the zoom the thin tails on the rings and the frosted glass are left out, and come in after it. With them the zoom ran at 34 pictures a second on a sharp laptop screen, without them at 56.
- "Your review of yesterday is ready" keeps its own way of appearing and does not fly with the rest.
- Someone who has not confirmed their email gets to that page as before, without the movement: the sign-in did not succeed.
- All sections are one commit, `258410e`, since none of them works without the others.

### What was checked

- `npm test`: 1360 passed (13 new). `tsc --noEmit`: clean. Production build: ok, in a copy.
- Every picture the browser drew, not only one per 100 ms, at 1280x760 and 390x844, light and dark, with a made-up backend: from the press until Home has landed the logo is in all of them (for the lower button: from when it comes into view, about a tenth of a second after the press). Same for signing in by email and for opening the app.
- Pictures a second: 53 to 60 in all movements, also with the processor four times slower. The longest gap was 39 ms.
- Home's data after 0.1, 3 and 20 seconds and failing; pressing twice; Back from the sign-in; an old session; Google and back; a new person; a press while Home still flies; reduced motion. After landing nothing is left on the elements, the phone's menu sticks and the page scrolls.

### Not possible here

- The real Google page and a real iPhone. Google was replaced by an empty page.

### Try this

Open the front page in a private window. It zooms out. Press Get Started, sign in, and watch the logo: it should never leave the screen until Home has come out of it. Do it again while signed in, once with the button at the bottom. On your iPhone, once it is published, remove the PlannrAI icon and add it again.

## 21. Things on the screen

Prompt 91, 30 Dec 2026. Almost everything on the list was real. What was already gone, or not a mistake, is said below.

### Repaired

- **Buttons pressed twice**: a shared button stays off while it is busy.
- **Locked** on a block is saved, in both directions, and other changes leave the lock alone. Also found: on a day that is already over a goal's limit, a block could not be locked or renamed at all. The limits now count only when a block moves.
- **Light mode**: the banners on Home, "Weekly Review Notes", and texts on the calendar, goals and Settings that only had a colour for dark mode.
- **In each other's way**: the review card stays above "Unsaved changes"; the end-of-day window leaves room for the iPhone's line.
- **Names for screen readers**: about 50 buttons with only an icon, the switches in Settings, "Recur weekly", "Locked" and the fold button. A test finds new ones without a name.
- **An old day** opens in the calendar on that date. Without blocks the old screen stays.
- **A wrong address, or a page that breaks**, gets its own page. Try again loads the page anew. The login page had an error page that showed the technical message; that is gone.
- **Deleting**: goals and chats ask in the app's own dialog. Notes and commitments go at once, with Undo for a few seconds.
- **Near midnight**: Home and the weekly review used the server's day, which was wrong at night in India. West of London the calendar's week missed its Sunday. Also found: a changed due date of a note was never saved.
- **Small ones**: a goal of more than 180 minutes shows its minutes; the month picker is solid; switched-off commitments do not count on Goals; **Undo** after moving a block. Also found: the month opened behind the blocks, and a click beside it did not always close it.

### Already right

- Changing only the days of a long goal kept its minutes. Only the slider was wrong.
- The due date line in `MindspaceBoard.tsx` near 740: the date is stored without a time, so it cannot shift.

### Left, and why

- Still under 4.5 to 1 in light mode: the brand's orange texts and buttons (about 3 to 1), the approved block colours, red danger texts, and the rest of Home ("Coming Soon", the numbers of the pillars). These are design choices.
- Some date sums on the server are only wrong if the server itself stands west of London. The published one runs on London time.
- `api/next-move` uses the server's hour for morning and afternoon. The part that shows it is not used.
- `home/summary` still lists switched-off commitments under `anchors`.
- `lib/context-service.ts` is not used by anything.

### What was checked

- `npm test`: 1430 passed (70 new). `tsc --noEmit`: clean. Production build: ok, in a copy.
- Browser with a made-up backend: 35 checks at 1280 wide and 31 at 390, all pass. Home, Review and Settings in light mode were looked at.
- Dates at 00:30 and 23:30 in Asia/Kolkata and America/Los_Angeles, with the server on three different clocks.
- Changed test: the upper limit of a goal's minutes in `target.test.ts`, from 180 to 1000, for a goal of 999 minutes.

## 22. Safety and old copies

Prompt 92, 30 Dec 2026. Each point was shown to be real before it was repaired.

### Repaired

- **Pages kept on the phone** (`public/sw.js`): pages of the app, sign-in pages and addresses with a code were all kept, also after signing out. Now none of them are. What Next.js fetches to go to another page is never kept, so nobody stays on an old version. Pictures with a fixed name show at once and are renewed for the next time. Failed answers are not kept.
- **Offline** there is a page of our own with **Try again**. Signing out throws away everything except that page, the app's icons and its manifest.
- **Tapping a notification** goes to its page when the app is already open, and only to pages of our own.
- **After signing in** you can only be sent to a page of our own. Before, 17 of the 17 bad addresses tried were followed.
- **"End-to-end encrypted"** on the login page and "Supabase (encrypted)" in Settings now say "Encrypted in transit and at rest".
- **The log** no longer holds security tokens, undo codes, what someone writes to the coach's planner, or whole answers of the AI.
- **Every change to data says whose it is**, in all the files on the list. In all of them the code had already checked the owner first, or the database did, so this is a second lock and not a leak that was open.
- **The limit on sign-in attempts** only counts the four actions the app uses. `calendar/anchors` passes on a protected route, so it was left.
- **For search engines and shared links**: `robots.txt`, `sitemap.xml` and a picture. The line of the front page is now used everywhere. The addresses use `https://plannrai.in`; that is one line in `src/lib/site.ts`.

### For Aarav to look at

- **The privacy page** says that AI providers "do not receive your other account data". The coach does send them the calendar, the goals and what she remembers, because she needs them to answer. That sentence should change. The page also promises an export of all personal data, but to-dos, commitments and preferences are not in it.
- "Your data is private. Always." is on the front page. It was left, but it is a strong promise next to the above.
- **`test-delete-auth.js`** in the root deletes a real account when it is run. It was not run and not deleted. It is best removed.
- **The limit itself is very wide**: 5000 sign-ins in 15 minutes from one address. It is also asked by the login page, so someone who talks to Supabase directly goes around it. Supabase has its own limits; check them there. The other way round, only 2 sign-ups or reset emails a day are allowed from one address, which a school or a family can reach.

### Seen, and left

- `ai/translate`, `goals/execute` and `routines/apply-to-calendar` are not called from anywhere.
- "Complete" on a habit stack cannot work: the route does not get the id in this version of Next.js. Habit stacks are your decision.
- The log still has titles of blocks and commitments in some lines of the planner. With `WEEKLY_REVIEW_DEBUG_PROMPT` set, it has the whole question of the weekly review.
- The service worker is only started from Home and Settings. `ServiceWorkerRegister`, which would do it everywhere, is not used.
- The middleware was not changed: it already lets the new files through.

### What was checked

- `npm test`: 1524 passed (94 new). `tsc --noEmit`: clean. Production build: ok, in a copy.
- A browser with a made-up backend: what is stored after opening pages, signing out, a stopped server at 1280 and 390, a second build with another text, and the push messages. All pass.

### Not possible here

- A real tap on a notification, and a real iPhone. The tap was imitated.

### Good to know

After publishing, the first opening on each phone may show the old version once more. After that it is always the new one.

## 23. Donna says what she did, and when she cannot think

Prompt 93, 30 Dec 2026.

### New

- **A move is called a move**, with the old place: "Done. I moved Reading from today 17:00 to Friday, 09:00." On the same day: "Done. I moved Gym from 14:00 to 19:00 today." This is so for every move, also after tapping a time.
- **Add a second one instead** is under the answer when the words could also mean a new one ("put", or a free sentence that the AI read as a move). It puts the first back and adds the new one, with one Undo for both. It can also be typed. It goes away when the move is undone, and it refuses when something else took the old place.
- **"Add" and "another" never move**, also not when the AI suggests it. "Put another reading on Friday" adds as well.
- **No AI**: she says "I can't think freely right now. Give me a name, a day and a time and I can still add it, for example: add gym tomorrow at 8pm for an hour." Under it is **Send again**, also after a reload. If she had asked something, that question stays open.
- When an AI answered and did not understand, the old sentence stays.
- A fault on the server no longer shows its own text in the chat. It is only in the log.

### The code was different from the prompt

- **"Put reading on Friday" only moved when today was a Friday**, or when there was a Reading on that Friday already. On other days it quietly added a second one. Now the day it is makes no difference: with exactly one Reading ahead in the coming week it moves, and offers the second one. With several, or with a length ("for an hour"), it adds as before.
- **"Schedule reading on Friday" always adds**, and never moved. That was left, so it has no button.
- "Put reading on Friday at 9am" gave up when something else was at 9. Now she says what is there and offers another time.

### Changed tests

- 18 expected sentences in `coach-ask-or-act.test.ts` had the old wording ("Done. Gym's at 19:00 today."). Only the wording was changed.

### What was checked

- `npm test`: 1556 passed (32 new). `tsc --noEmit`: clean. Production build: ok, in a copy.
- 50 browser checks with a made-up backend at 390 and 1280: the five sentences, the button, Undo after it, reloads, and no AI. All pass.

### Good to know

- An AI that sends back something broken counts as "did not understand" when it reads the message. In the later steps the code only hears that all of them failed, so there it counts as "no AI".
- On a Friday, "put reading on Friday" moves today's Reading to next Friday, also when there are more in the week. That was so before; now she says it.

## 24. Everything checked once more

Prompt 94, 30 Dec 2026. The short version is `prompt-queue/GOOD_MORNING.md`.

### How

- Everything since before Prompt 77 (`80fab38`) was read by three fresh reviewers. Each finding was tried or traced before it was repaired.
- Every page at 1440x900, 1280x720, 820x1180, 390x844 and 360x640, light and dark, with a normal week and with a new, empty account. The coach in all seven themes.
- The app was used at 1280 and 390 with a made-up backend: goals, planning twice with a locked block, dragging and holding, done and incomplete, notes, Donna, both reviews, every setting, signing out and in as somebody else.
- Things going wrong: slow, no and failing answers, no network, a sign-in that ran out, two calendar tabs, midnight in India and Los Angeles, the night the clock changes, less motion, only the keyboard.

### Repaired

- **Donna** (`8cab07d`): "add … later" stays an addition, only blocks that were named are turned into a second one, and "6 or so" goes to the AI.
- **Log** (`a69d2ec`): commitments are no longer written to the log in full.
- **Menu and logo** (`c97c341`): previews also work next to the review card; an empty Home is not kept as a preview; Get Started works when the app was open before.
- **Review card** (`72c8a15`): it covered the coach's message box on a laptop.
- **Calendar** (`599d684`): Undo after changing the week, or a slow answer, could empty the week on screen; one failed change took others back with it.
- **Goals** (`7372f76`): editing a goal of more than 180 minutes, or an uneven number, changed its minutes.
- **Notes** (`043c323`): a note that could not be saved now says so, with Try again.
- **Home and Settings** (`a284eee`, `2be881a`): a suggestion that was dealt with goes away; a setting changed while saving is kept; an empty day is not called finished; a goal's title can be read in light mode.
- **Drop-downs** (`52c483c`): they work with the keyboard, and a failed save keeps what was chosen on the screen.
- **Windows** (`f85e342`): Escape closes the window on top, Enter opens a block, and the chosen "Archetype" shows its name instead of "bear".
- **A new day** (`1f5000d`): Home notices midnight, and Home and the calendar go to the new day when the app is opened again.

### Speed

- At phone size on a computer slowed down four times: 58 to 60 pictures a second everywhere, as in section 18. The logo's journeys: 53 to 62.
- The heartbeat shows one gap of half a second in each round. The light is off the screen of a phone then, so nothing moves.
- JavaScript for the first view, compressed, before Prompt 77 and now: front page 256 and 274 kB (+7%), Home 304 and 344 (+13%), calendar 356 and 414 (+16%), coach 330 and 380 (+15%). The old version was built without one small package that is no longer installed.
- Seven pages, twenty times round: memory goes from 10.9 to 12.6 MB and levels off; listeners stay at 548.

### Older, and left for Aarav

- **Planning a week in the middle of it** also puts blocks on the days that are over (on a Friday: meals, sleep and Assignments on Monday to Thursday), and removes today's ticked and running blocks. It is how a week is planned, so it was not touched.
- **Settings gives no warning** when it is left with unsaved changes. The prompt expected one, but there never was one.
- After missed blocks were moved, the review of that day no longer knows them and says "Everything done".
- `profile_preferences.meals_per_day` now goes before `profiles.meals_per_day`. Where the two differ in an old account, the number of meals can change.
- A block has no handles to make it longer or shorter; that is done with Edit next to its time. "Skip" is called "Incomplete" and is saved as missed.
- In a note on a phone the date and the priority are cut off; at 360 wide the round plus covers "Open Calendar" until the page is scrolled; at 1280x720 the Next button of the first setup page is half below the edge.
- Names of blocks are still in some lines of the log.

### Not possible here

- A real iPhone, the real Google page, answers of a real AI, and the real database.

`npm test`: 1574 passed. `tsc --noEmit`: clean. The linter shows no new faults. Production build: ok, in a copy.

## 25. The first button, and real previews

Prompt 95, 30 Dec 2026.

### Section 1: "Something went wrong" after Get Started (`1542014`)

- **Cause:** a file of the app that does not arrive once is never asked for again by the browser code. After a new build the old file names are gone too, so one missing file broke the page for good. The same went for a file behind the previews, the error page and a date package.
- **Now:** a file that fails is noticed, the page is loaded anew once by itself, and the logo stays on the screen meanwhile (about 0.6 s longer). When it fails again within 30 seconds, there is a plain message with Try again, and no endless circle.
- Tried with every one of the 47 files Home needs failing once, a cut-off answer, a server error, no network, a sign-in that is refused once, and a file that never comes; both buttons, with and without being signed in, 1288 and 390 wide.
- Not tried in a browser: the last page of all (`global-error.tsx`) loading itself anew.

### Section 2: the previews show the real pages (`884bbd0`)

- Once the first page is there and the browser is idle, the contents of the other six are fetched one after the other: done after about 5.5 seconds. Seven or eight requests, each address once, only GET. Not on a phone.
- Each preview is drawn by the drawing part of its page (`page-drawings.tsx`), out of sight, and kept as a still copy. For that the calendar (`calendar-view.tsx`), the coach (`ChatView.tsx`) and Goals (`goals-content.tsx`) were split into a part that loads and a part that draws. All ten pages, old and new next to each other, are the same picture (at most 11 pixels differ, which is the clock).
- All six pages also open with that content: there after about 65 ms without an outline, and refreshed behind it.
- After a change in the app, only what the change can touch is fetched again, four seconds after the last one. A failed answer keeps the outline and is tried once more after 30 seconds, without a message.
- Yesterday's review is still waiting after its preview was shown: nothing was written. Someone else signing in sees nothing of the first account.
- Home is as fast as before (170 ms in both), and the panel moves at 60 pictures a second over a calendar with 160 blocks.
- The prompt says `/api/profile/me` only reads. For an account without preferences it also saves the first ones. The preview now asks with `?peek`, which saves nothing.
- Home itself is not among the six, so its preview is an outline until it has been open.

`npm test`: 1592 passed. `tsc --noEmit`: clean. Production build: ok, in a copy.

## 26. Find the mistakes that nobody found yet

Prompt 96, 30 Dec 2026. Round by round: make it go wrong, prove it, repair it, prove it again. The mistake that started this ("Something went wrong" after Get Started) Aarav found himself, after a check of everything had passed it. The checks only tried what works.

### Worst first

- **A page without any styling.** When the one stylesheet failed once, every page stayed plain text on white. React puts the styles and scripts above our small watcher in the first HTML, and the browser runs the watcher only after the styles. What failed quickly failed unseen, sometimes React itself too. The watcher now also looks back: styles are asked for again, and at the end every script has to have arrived. Tried with every file on every page.
- **Changes that got lost.** An answer from before a change came later and put the old state back, in the calendar, notes, goals and settings. Two quick changes to one note could be saved in the wrong order. Undo of a planned week also removed what was added or changed after it. All three repaired.
- **Donna:** "yes" could be about an older question; Stop could come too late and still change something; Try again could do it twice; a second change in one answer was not mentioned; "until midnight" was not understood.
- **Half an answer looked like nothing there.** An empty or cut-off answer showed no notes, no goals, an empty calendar, and broke the daily review. It is asked for again now, and after that the page says it could not load.
- **"Not saved yet" went away after ten seconds**, and then nothing said that a note was only on the screen. It stays now. A signed-out tab says that it is signed out.
- **Another tab or the phone:** notes, goals and calendar stayed old until a reload. They look again when you come back after 20 seconds or more.
- **Numbers that did not agree:** Home, Goals and the reviews counted partly done, cancelled and fixed blocks differently. A block past midnight counted as minus twenty hours. A changed commitment changed in Settings and not in the calendar.
- **The weekly review** could not be sent again after it broke off, and repeated its failure for minutes.
- **Your data as a download** stopped at 1000 rows for each table, and left out what could not be read without saying so.
- **Going Back while Home was loading**, a file that hangs, and a preview that could not be drawn left the way in stuck.

### The six that were known

- "Everything done" after moved blocks: the day keeps showing them as moved. They are counted only on their new day.
- The date and "Medium Priority" in a note fit from 360 wide; the bin moved down to Cancel and Save.
- "Open Calendar" keeps free of the round plus at every scroll position.
- The first setup page fits in 1280x720. From 1280x600 on, Next is in sight.
- Light mode: orange, red, green, blue and purple words are a darker shade, only as text. In the weekly review the beam is lighter in light mode, because it runs from white into purple under the same text and no colour is readable on both. The dark look is unchanged.
- The log has no names of blocks, goals or commitments, and a test keeps them out.

### What was tried

- Every script and every answer of the server failing once on every page (some 720 and 90 tries), every answer failing for good, as a wrong page, empty, and cut in half. That was at 1288 wide; at 390 the answers failing once and cut in half, and the styles, the core files and the file of each page. For moving from page to page only the file of the page itself, and the page answers of the two reviews.
- Answers of 0.3 to 4 seconds in any order while moving through ten pages; double presses; offline while saving; signed out on five pages; two tabs; the next morning in an open tab.
- Blocked, full and broken browser storage, no service worker, 200% zoom, reduced motion. No, 200 and overlapping blocks, a name of 120 letters, a block over midnight, deleted goals, everything empty that may be empty, an account from before the newest columns. These at 1288 and 390 wide.
- Five reviewers who did not know the code. Each of their findings was tried before it was believed.
- Once during these checks the page of a past day showed a wrong date (10 January). It did not come back in later rounds, and no cause was found.

### Kept found

Tests went from 1592 to 1646. New kinds: an answer that comes too late, changes out of order, a file that failed before anyone was watching, half an answer, a wrong question to the server, and a log without names.

### Good to know

- "Try again" while Donna is still answering happens once, but only if both reach the same running server.
- `block-status` changed only in how a goal's total counts partly done blocks.
- Wrong questions to the server now get 400 or 404 instead of 500, so their own message reaches the screen.
- The notes that were archived are still limited to five and seven days, so the number of notes done in a weekly review can be too low.

### Left, with advice

- *(Done in section 27.)* **Blocks before 06:00 are not visible in the calendar.** The grid starts at 6. Advice: let it start at the hour of the first block. Too large for this round, because dragging counts from the same hour.
- *(Plan Week done in section 27, Donna not.)* **Plan Week does not know about locked blocks**: a goal placed on one is dropped without a word. Donna can push a locked block aside. Both are planner decisions, so not touched.
- **Deleting the account** says "No data was removed" when a part of it already was. Only the sentence is wrong; the route was off limits.
- **`rate_limits`** has no row protection in the database. Needs a migration.
- Some AI routes have no AI limit of their own, only the general one. The longest text is limited now in two of them.
- Not used by any page, and could go: `goals/execute`, `settings/apply`, `home/reality-intake`.
- Subscribing to notifications on a device that another account used, and actual times by the server's clock: not changed.
- *(Done in section 27.)* **Still below 4.5 to 1 in light mode:** white words on orange buttons (3.3), and the calendar's own block colours (2.0 to 4.5, past blocks are faded on purpose). Those are the approved colours.

### Not possible here

- A real iPhone, the real Google page, answers of a real AI, the real database. The last page of all (`global-error.tsx`) loading itself anew was not tried in a browser.

The checks of section 1 of Prompt 95 passed once more at the end: every way in, both buttons, both widths, and all 53 files Home needs.

`npm test`: 1646 passed. `tsc --noEmit`: clean. Production build: ok, in a copy.

## 27. The night, locked blocks, light mode, and the preview of the calendar

Prompt 97. Four commits, section 4 first, as asked.

- **The preview** (`549c28f`): resting on Calendar always shows today at now. A copy that is only half drawn is never kept, and a list in a preview keeps its place.
- **The whole day** (`8fd1542`): the grid starts at midnight, with a light shade over the night. It opens at now, or where the day starts. Going to another day or week keeps the time you were looking at.
- **Locked blocks** (`667f883`): planning a week goes around them in every mode. A locked block of a goal counts for its minutes. The window says which goal is short and why, and after applying a note says what had no room. A goal or meal that lands on something taken gets another place first: a goal on the same day or the nearest one, a meal within 90 minutes.
- **Light mode** (`aa1aac0`): white words lie on a deeper orange (4.64 to 1). The names in the calendar are darker. What is done, missed or cancelled steps back as a block, and its words keep their colour.

### What was measured

- Every text on every page in light mode, at 1280 and 390 wide. All words in the calendar and all white words on orange buttons on these pages are at least 4.5 to 1. The buttons inside windows use the same colour but were not measured one by one.
- Dark mode on 12 pages and Ocean on 12 pages in dark and on the calendar in light, against the version just before the light mode change. The only differences left are a few pixels that also differ between two pictures of the same version. This comparison found one mistake, paler marks on missed blocks in dark mode, which was repaired. The other six themes were not compared.
- Planning with something locked every evening in all three modes, a week with no room, and a block locked between planning and applying: 30 browser checks, no "PLANNER BUG" in the log.
- The preview three times in a row, in dark, light and Ocean, also on a slowed-down computer. The script reports 9 of 181 checks as failed, because it wants every pixel equal. The differences are a few pixels at the rounded edge and shades nobody can see.

### Left

- **Donna can still push a locked block aside** when she adds or moves a block onto it. Blocks made by hand are locked from the start, so stopping her changes what she can do. Advice: let her ask first.
- **Still pale in light mode, not orange and not in the calendar:** the weekly minutes of a goal in green and yellow (1.9 to 2.4), the percentage in the purple bar on Home (2.7), "Up Next" on Home (4.4), and the "Coming Soon" card, which is faded on purpose.
- What planning does with today's ticked blocks and with days that are over, and one body block a day: not touched, as asked.

`npm test`: 1708 passed. `tsc --noEmit`: clean. Production build: ok, in a copy.

## 28. The coach gets an answer from the AI again

Prompt 98, commit `0f96cae`. This time the real services were called, with an invented person and week and the fake database.

### Why she could not think

- An ordinary message is about 12,000 tokens. Groq's free plan refuses more than 8,000 (error 413), and Groq was asked first.
- NVIDIA switched off the model we used on 3 October. Cerebras and the paid OpenRouter models have no credit left (402).
- Google was asked last, when most of the time was gone.

All seven keys are accepted. The keys were never the problem.

### What `npm run check-ai` showed

| Service | Model | Works | Short question | Real size |
|---|---|---|---|---|
| Google | `gemini-3.1-flash-lite` | yes | 1.6 s | 1.0 s |
| Google | `gemini-3.5-flash-lite` | yes | 0.7 s | 12.7 s |
| Groq | `gpt-oss-120b` | yes | 0.3 s | 0.4 s |
| Groq | `gpt-oss-20b` | yes | 0.4 s | 0.6 s |
| Groq | `qwen3.8-27b` | yes | 0.3 s | 0.6 s |
| Cerebras | `gpt-oss-120b` | no: no credit left | | |
| OpenRouter | `nemotron-3.5-super-vl:free` | yes | 0.4 s | 0.6 s |
| NVIDIA, 3 keys | `qwen4-35b-a3b` | yes | 0.3 to 0.7 s | 0.5 to 11 s |

### What is different

- All model names are in `src/lib/ai/models.json`, each with a variable to change it. A test finds a name anywhere else. Every AI call goes through `callAI`.
- Changes to the calendar ask Google first, short questions Groq. NVIDIA is last. The older Google model goes first because the newer one took 10 to 13 seconds three times.
- What cannot work is skipped: too large, no key, no credit, retired, or too many calls. Each model has its own switch.
- 10 seconds for one try, 25 for a message, and a second service starts after 6.
- An empty, cut off or broken answer goes to the next service.
- Home asks for its briefing once for each person and day. The "thinking" after a changed block, which nobody waits for, never uses Google or Groq.

### Ten messages through the whole route

| Message | Answer | Seconds |
|---|---|---|
| i want to do gym at 6 instead | Guitar's at 17:30. Does 16:30 work? | 2.2 |
| how is my week looking | Sam, you're at 44% completion this week, which is a red flag. You're behind on Guitar (135/300min) and need to hit the gym and reading targets today to stay on track. | 1.5 |
| im so tired today, bad night | I'd take Gym off your calendar, take Guitar off your calendar and take Reading off your calendar. Should I? | 1.7 |
| what do i have left today | You've got free slots at 13:45–15:00, 16:00–17:30, 18:15–19:00, and 21:00–22:15 today. | 1.4 |
| can you fit in 30 minutes of guitar somewhere tomorrow | Added Guitar, 16:00 to 16:30 tomorrow. | 2.1 |
| my friend moved to delhi | I'm sorry to hear that, Sam. Since that's not a task I can schedule, is there anything specific you need to get done today instead? | 1.3 |
| push maths to saturday morning please | Which one, Maths exam at 10:00 tomorrow, Maths exam at 10:00 on Saturday or Maths exam at 10:00 on Sunday? | 0.0, no AI |
| whats the best time to study for my exam | You have a 1h 15min window at 13:45 and a 1h 30min window at 16:00. Given your high energy and the upcoming exam, I recommend the 16:00 block for peak focus. | 5.3 |
| i dont feel like reading tonight | I'd take Reading off your calendar. Should I? | 2.0 |
| thanks, you are great | Don't get comfortable. Now tell me what you're actually working on this afternoon. | 1.0 |

Every message got an answer. Some answers are poor; that is Prompt 99. With Google taken away, three messages were still answered, in 1.2 to 4.6 seconds.

About 80 real calls were made for this prompt, some 30 of them to Groq, spread over its three models.

### Good to know

- **Free services may use what is sent to them.** Free plans often allow the service to learn from the text, and a free OpenRouter model is now in the list. The privacy page should say which services get calendar and goals. Not looked up for each service.
- If Vercel has variables such as `NVIDIA_MODEL_LARGE` or `GROQ_MODEL_LARGE` with an old name, they win over the new list. Remove them there.
- `/api/ai/health` asks only the short question, at most once a minute, and ten times a day for each person.
- `ai/translate`, `ai/intake`, `intent`, `routines/generate` and `goals/decompose` are not used by any page. They use the list too.

`npm test`: 1751 passed. `tsc --noEmit`: clean. Production build: ok, in a copy.

## 29. Donna understands what is written

Prompt 99, 30 Dec 2026. Commits: `cb5f0a0` (sections 1 and 2), `3c8f4fd` (3), `f521850`, `f3fa398`, `8ee85cc`, `73c1fd6`, `81e65a8`, `962db4d`, `b3d8ac4`, `35bd3ce` (4), `9cc539c`, `44838b3` (5).

### What was wrong

- Pieces of words decided what a message was, before anybody read all of it.
- Two calls in a row, with about 12,000 tokens of instructions and calendar, made her slow and vague. It is one call now, with about 2,800.
- What the model wanted to change counted for more than what the user had written.

### The exam: `npm run coach-exam`

64 messages and 13 conversations with the real AI, an invented student and the fake database.

| Run | Messages | Conversations | Wrong changes | Calls |
|---|---|---|---|---|
| All services, first full run | 62 of 64 | 7 of 11 | 3 | 118 |
| Without Google, messages only | 57 of 64 | not run | 0 | 56 |
| All services, last full run | 62 of 64 | 12 of 13 | 0 | 131 |

- After the last full run the three that were wrong, and five more conversations that a repair touched, were asked again: all right. **There was no complete run after the last two repairs.** The same message can get another answer the next time.
- Without Google these were wrong: "gym at 6 instead", "i called the dentist", "what do i have left today", "whats tomorrow like", "when is gym after today", "whats on my list", "aaj gym nahi jaunga yaar". Three of them are now answered by the code, without an AI.
- Three examples in the instructions are also in the exam, word for word or nearly: "my friend moved to delhi", "gym was too easy today", and the weather. Those say little about how well she understands.
- I changed two checks of the exam: "nice, what time is it" became "nice, when does it start", because it could mean the clock; and "schedule" counts in the answer to "what can you do".
- The checks are looser than a person. Reading all the answers showed two mistakes they had passed or not named: a second Chemistry instead of a moved one, and "yes cancel it" taken for a no. Both are repaired.

### In the browser

Production build, made-up backend, real AI: ten messages at 1280 and ten at 390, answers in 0.1 to 3.4 seconds. This found what the exam had not:

- "ok good night" was a yes to her last question, and moved a block.
- "actually no, tomorrow" and "no wait 6" asked "Should I?" again.
- With the first service slow, an answer took 10 seconds. Another service now steps in after 3, so it is about 3.4.
- With every service off: the honest sentence at once, adding and moving still works, and Send again gets a real answer when they are back.

Pictures: `prompt-queue/reference/check/99-1` to `99-4`.

### Tests

Removed: `intent-classifier.test.ts`, with the code it tested. Changed because there is one call instead of two, or because the wording is new: `coach-ask-or-act`, `coach-called-by-name`, `coach-day-chat`, `coach-name-saving`, `coach-no-ai`, `coach-review-fixes`, `coach-second-one`, `coach-thanks-and-next`, `coach-whole-message`, `wording-and-weigh`, `unified-client`. New: `coach-one-answer`, `ask-ai`, `no-ai`.

### Good to know

- About 650 real calls for this prompt, all with made-up data. That is a lot for free plans: the limits of today may be used up.
- Not good yet: she sometimes offers to remove something when you only tell her about a visit. She asks first, and changes nothing without a yes.

## 30. The API and safety

Prompt 100, 30 Dec 2026. Commits: `cda025f` (1), `8fd7909` (2), `f31f71d` (3.6), `038d48c` (3), `f4acea5` (4), `3d00734` (5), `df22aac` (6), `6eee63f` (7), `e2d811b` (8), `f87dec0` (9).

### What is different

1. **Sign-in.** A short outage no longer signs anybody out or sends them through the first setup again. A renewed session goes along with a redirect.
2. **Notifications** stop with the person who signs out, go only to real push services, and only the schedule can send them.
3. **API.** Only our own addresses, not every `vercel.app`. The size is counted while a body comes in. Settings are checked. No database texts in answers. 29 routes that nothing called are gone.
4. **Limits.** All AI of one person together: 20 a minute, 300 a day. Sign-in has limits for a network and for an address. A counter that hangs no longer holds up the app.
5. **Database.** A migration, not applied: `20261230000000_close_open_doors.sql`.
6. **Security log.** It is really written now, and only what matters. It needs `AUDIT_LOG_ENABLED=true`. Sign-ins with a password go straight to Supabase and are not in it.
7. **Export** is saved as a file, and says why when it cannot.
8. **Time.** The day and the week are where the user lives, not in India for everybody.
9. **Next.js 16.5.3** instead of 16.2.6, with `eslint-config-next`, all of Tiptap, and what `npm audit` could repair within the same major version. Production packages with a known hole: 53 before, one of them critical, 5 now.

### Checked

- In the browser against a made-up backend: profile unreadable, Supabase away, an expired session with a redirect, a foreign address, 5 MB in pieces, every page with the content security policy on, Google sign-in up to the point where it leaves, export in Chromium and in WebKit as an iPhone.
- On the old and the new Next.js: the first button with 13 kinds of failure at 1280 and 390, the menu previews, a note with a table.

### What the update would have broken

- **Saving any setting.** The new `zod` calls a field of unknown type required. One word in `settings-schema.ts` solves it.
- **The first button**, when everything fetched ahead was cut off half way: it stayed on the logo until "Try again". If the page is not there after 4 seconds and the server answers, it is now loaded anew by itself. There is no unit test for this, only the browser check.

### Left

- **`npm audit` still lists** `domutils`, `htmlparser2` and `sanitize-html` (one hole; the repair needs Node 22.12, this computer has 20), and `glob` with `minimatch` (needs a new major version; nothing in `src` uses `glob`, so it can probably be removed).
- **The migration was never run**, not even in a test: there is no Postgres here.
- The packages were installed and tested in a copy. `node_modules` in this folder is still the old one, because the app was running from it. `npm install` brings the new ones.
- `habit-stacks/assist`, `generate` and `save` have no page any more. They stay until Aarav decides about habit stacks.
- About 60 other files were already unused before this prompt.
- In Next.js 16 `middleware.ts` is called `proxy.ts`. The old name works and gives a warning.
- On a slow computer the preview in the menu sometimes does not come when the mouse is there a second after loading. The same in both versions.

Removed routes; reverting `f31f71d` brings them back: `ai/intake`, `ai/morning-briefing`, `ai/optimize-habits`, `ai/suggest-goals`, `ai/translate`, `analytics/overview`, `behavior/log`, `calendar/add-block`, `calendar/anchors`, `calendar/conflicts`, `calendar/conflicts/resolve`, `calendar/resolve-conflict`, `calendar/update-block`, `goals/auto-schedule`, `goals/check-conflicts`, `goals/decompose`, `goals/execute`, `goals/generate-strategy`, `habit-stack`, `habit-stack/[id]/toggle`, `habit-stacks/[id]/complete`, `home/reality-intake`, `intent`, `routines/apply-to-calendar`, `routines/generate`, `schedule/sync`, `schedule/undo`, `settings/apply`, `settings/preview-regenerate`.

`npm test`: 1921 passed, with the old and with the new packages. `tsc --noEmit`: clean. Production build with the new packages: ok, in a copy.

## 31. Three small things in the chat

Prompt 101, 30 Dec 2026. Commits: `4911cf2` (section 1), `15bcde4` (sections 2 and 3). All three points still applied.

- **The review that is due** is one row below the title of the chat, with the same words. The newest message stays where it was when the row closes, and so does the place of someone who has scrolled up. The Monday review uses the same row; its button says "Start" there. On all other pages it is still the card.
- **A yes to her advice** is done at once, with Undo: "should i skip the assignments then?", "it's better to rest", "yes". She still asks when she only half agreed, when the block is locked, when another day was meant, and for several blocks or a goal. "ok" does not count as a yes here, because it can also mean "I heard you".
- **A day in order of time.** Free time is told between the blocks and never lies over one. Blocks that were taken off are named apart. The cause was larger than the picture showed: what is fixed every week (college, for example) was missing from the day the AI got, so its time could be called free. The free times in `context-builder.ts` were read by nobody and are gone.

Tests: new cases in `coach-one-answer`, `ask-ai` and `no-ai`. One line of `ask-ai` was changed, because free time is written differently. In the browser: 48 checks at 1280 and 390, dark and light. Real AI: 10 calls, 3 of 3 messages and 2 of 2 conversations right. The new "yes" itself was tested with a made-up AI only.

`npm test`: 1931 passed, with the old and with the new packages. `tsc --noEmit`: clean. Production build with the new packages: ok, in a copy.

## 32. What Aarav decided

Prompt 102, 31 Dec 2026. Commits: `5e197f1` and `2c0be4a` (1), `547b049` (2), `4a0d97e` (3), `207be22` (4), `f47c89b` (5), `36a1aaf` (6), `76bd868` (7), `7c9d1f9` (8), `fe0fae8` and `44860e3` (9). Sections 1 and 9 have two, because looking in the browser found a mistake in each.

### What is different

1. **Planning starts now.** What was before now, is ticked or is running stays. A block not ticked today: a sport one still holds the day, the others can be planned again. Meals and routines whose time has passed are not caught up. A plan for today with no time left is refused, with the reason. The preview shows what stays and what is new, and opens at the first new day. Blocks waiting for a new place get it after the plan, so the preview does not show them.
2. **Donna asks before she moves a locked block**, and names it. "whatever" is not a yes. If there is no room for the locked block, she says so and changes nothing.
3. **"Ask before changing" is gone.** The column in the database stays.
4. **Settings are saved at once.** "Saved" or "Not saved" is next to the title. A refused value goes back, with the reason. What could not be sent waits, also on another page, but not over a reload.
5. **Two sport blocks a day** is a switch, off for everybody. Separate days come first, even with a shorter session.
6. **Habit stacks are gone** from the code. Tables, types, export and account deletion stay.
7. **`test-delete-auth.js` is gone.**
8. **The privacy page** says what is sent, to whom, and what a free plan may do with it.
9. **Goal cards in light mode:** words now have a contrast of 7.8 or more on a plain card (green and yellow had 1.9 to 2.4). On the darkest spot measured, where the backdrop shines through, the shades still reach 4.5. Purple words are a little deeper too, for the same reason.

### Where the code disagreed with the prompt

- **Section 2:** "removing a locked block still asks, as now" was not so for one that was named: "cancel guitar" was done at once. It asks now.
- **Section 5:** `week-orchestrator.ts` is used only by two old scripts and was left alone. Also found and repaired: "I'm behind" and "reduce" could put two sport blocks on one day, a push to tomorrow was not checked, and a swap could go over the days a goal wants.
- **Section 8, the text of the prompt was changed in these places:**
  - "first name" became "name": the prompts for the daily insight and for splitting up a goal get the full name. The chat gets the first name.
  - Added: energy, mood and stress, what was completed or missed and the reason given, and that the next service is asked when one does not answer.
  - The week is planned without AI, so "to plan your week" became "to plan a day, to sum up your day or week, or to suggest steps".
  - **The email address:** no code was found that sends it. The page adds "unless you write them in a message yourself".

### Left

- **Privacy page, section 7.2**, not changed because the prompt said so: it says that providers work under "strict confidentiality agreements" and only to deliver the service. It names Supabase, but a reader may take it to include the AI services, for which 3.3 now says something else. Worth a look together with Google's rules.
- **Dark mode**, not changed, as asked: white words on a chosen button have 2.5 on green and 2.0 on yellow, and purple minutes have 3.0.
- A paused goal still has pale grey minutes in light mode.
- The page about Pro still names "Dynamic Habit Stacks". It belongs to the decision about the "Coming Soon" card.
- On a phone, "Saved" is out of sight once you scroll down in Settings.
- Donna cannot change the switch for two sport blocks. Turning it does not plan anew by itself.
- Not checked: onboarding late on a Sunday, when few or no blocks may come out. In the browser: that the previews in the menu send nothing (by the code, they do not).
- The five new questions for the exam have not been asked. Donna was tested with made-up answers only.

### Tests

`npm test`: 2040 passed. `tsc --noEmit`: clean. Production build in a copy: ok, after section 5 and at the end. In the browser with a made-up backend: Settings 52 checks at 1280 and 390, the goal cards in light and dark, the preview of a week at 1280 and 390.

Pictures in `prompt-queue/reference/check/`: `102-settings-1280.png`, `102-settings-390.png`, `102-goals.png`.

## 33. Donna, simple

Prompt 103, 31 Dec 2026. Commits: `27f3519` (sections 1 to 4), `40098a7`, `2123a8f`, `44e41ab`, `562fb60` (sections 2, 5, 6 and 7). Sections 1 to 4 are one commit, because none of them works without the others.

### How it works now

- **The AI says what is meant.** Every request goes to it, about 1,850 tokens by our estimate (2,100 to 2,500 as the services count). It names the block and only what was said about the new place.
- **The code holds that to the message** (`which.ts`, `judge.ts`): the name, the day, the time, "the one after lunch", "it". If it does not fit, the AI is asked once more, and then the user.
- **The code decides where it goes** (`core-rules.ts`): open space first, then instead of one block of lower priority, and only then an idea of the AI (`no-place.ts`).
- **One gate** compares the calendar before and after. Every change from the chat, a button or a chip passes it.
- A move is done at once, with Undo and "Another time". Nothing is pushed along any more.
- Gone: the list of three times, the question about a locked block in the way, and the old code for both.

### Why no AI answered at 00:49

There is no log of that moment, so the cause is not proven. What was found:

1. **Most likely: the free calls were used up.** Prompt 99 made about 650 real calls that evening. OpenRouter allows 50 a day and was empty, Cerebras has no credit, and Groq allows only 100 calls a day for each of the two models measured. More than half of both was gone tonight.
2. **A fault of ours, repaired.** When the AI answered in a form the app did not know, the app threw it away and asked the next service, up to six, and then said that no AI could be reached. One message in the exam did exactly that.
3. **Another one, repaired.** A service that was slow three times was left out for a minute, also when nobody else was left. It is tried anyway now.

Not the cause, as far as the code shows: the limits for one person (one count for each message) and old model names (there are none in his settings). The live counter was not looked at.

### Which service reads best

The same 30 messages, one model at a time. "Right" is the right block, or a question where that is allowed.

| Model | Read | Right | Wrong block | Half within | Nine of ten within |
|---|---|---|---|---|---|
| Google `gemini-3.1-flash-lite` | 30 | 30 | 0 | 0.9 s | 1.2 s |
| Nvidia `qwen4-35b-a3b` | 28 | 28 | 0 | 0.7 s | 3.2 s |
| Groq `gpt-oss-20b` | 21 | 19 | 0 | 0.3 s | 0.6 s |
| Google `gemini-3.5-flash-lite` | 10 | 10 | 0 | 1.1 s | 5.1 s |

- Google's first model needed corrections in our code: at first 23 of 28 were right and one block was wrong. The others were measured after most of these corrections, so they had an easier start.
- Nvidia gave no answer twice. Groq was stopped because less than half of its day was left. The large Groq model was not measured for the same reason.
- `gemini-3.5-flash-lite` got only 10 messages, to save calls.
- The order is now: Google 3.1, Nvidia, Groq large, Google 3.5, Groq small, Cerebras, OpenRouter.

### The exam

| | Asked | Right | Wrong changes |
|---|---|---|---|
| New messages (right block, full weeks) | 44 | 44 | 0 |
| New conversations | 6 | 6 | 0 |
| Old messages | 28 | 28 | 0 |
| Old conversations | 6 | 6 | 0 |
| **The same exam without any AI** | 37 answered | 35 | 0 |

- **These are the numbers after repairs.** On the way there were three changes nobody had asked for: a project cancelled instead of moved, Gym moved instead of "that", and an essay at 15:30 instead of in the morning. All three are repaired.
- **Not asked: 39 old messages and 9 old conversations**, mostly talk and questions about the calendar. The 250 calls were used up. The instructions for talk are shorter than before, so this is the part to look at next: `npm run coach-exam` goes on where it stopped.
- At the end all saved answers were run through the final code again. Two could not be repeated without a new call ("gym at 6 instead" and the conversation about the study group). They were right before.
- Without AI she also asks "which one" for "my evening revision", and about 90 of the messages and conversations get "I can't reach the AI just now".
- **Questions changed**, because she no longer gives a list of times: the conversation "move gym", "the second one" is now "another time". "Move gym to 4:45 and reading to 9pm" now does the reading and offers another time for gym, and never moves the locked guitar. "3 baje" may also be answered with a question.

### Tests

- 2,000 random weeks with one request each: no rule broken, and open space taken whenever there was some. 300 more with "Another time", and 2,000 random changes against the gate. The rules are written a second time in the test. It takes about two seconds.
- The weeks found a mistake: a block until 23:59 lost a minute when it moved.
- Aarav's messages at 00:49, with and without "move assignments to 9:45", with and without AI.
- `npm test`: 2052 passed. `tsc --noEmit`: clean. Production build in a copy: ok.
- In the browser at 1280 and 390, with real AI and once with every AI off: his conversation, "Another time" three times, Undo, a yes to a lower priority. Pictures `103-….png` in `prompt-queue/reference/check/`.

### Choices made, to know about

- "Ok thanks" to "21:00 is free, want that?" counts as a yes.
- "Reschedule what I missed" has no limit of two a day any more: the nearest day with room comes first. Sport shares a day only when no other day has room, also with the switch for one sport block.
- The three buttons propose at most three blocks and take nothing off by themselves.
- "I won't make it to …" moves a block. Only words like cancel or skip take it off.
- "Friday morning" starts looking at 09:00, not at the time closest to the usual one.
- "Move that", when her last answer named several blocks, asks which one.
- The first plan after sign-up relied on blocks being pushed along. Of two that overlap only one is saved now, fixed ones first.
- `npm run check-ai` now sends 2,000 tokens for its larger question, like a real message.
- Real calls tonight: 250, all with made-up people.

## 34. A second look at Donna

Prompt 104, 31 December 2026, 02:14 to 02:36 IST.

### What is different

- **"No, studying at 8" after the right one was moved** is about that block, also when another day has one of the same name at 8. If the time is where it was, it goes back: "OK, Studying's back at 08:00 tomorrow." Otherwise it goes to that time, and one Undo goes back to the start. A bare 8 means the hour where it was, then the one that is free. The code decides this before any AI is asked, so a wrong AI answer cannot change it. Friday's is only meant when they say Friday. A block that was missed does not go back into the past.
- **One clear name needs no question.** If the AI has the wrong block, it is asked once more. If it is wrong again or does not answer, the code takes the one block the name fits. A second change that nobody asked for is dropped without a word.
- **Fixed blocks** always get the same answer, however the AI names them: by id, by name, as a commitment, or as the wrong block. Meals and sleep say where to change them.
- **"Cancel college tomorrow"** could have removed the commitment for every week when the AI answered with the commitment. Now she says that it is fixed.
- **"Yesterday" after midnight** can be the day that just ended, and "missed" prefers what was missed.
- **"I want to study for 5 hours tomorrow"**, with one hour planned, makes that block longer, or says how far it can go. The five hours are the total, not five more.
- **"Your week's full"** is only said when it is. Otherwise: "There's no other room this week. Tomorrow at 20:00 is free, want that?"
- **"Yes", "no" and "another time"** with nothing open: "Nothing's open right now. What should I change?" A yes to advice ("better to rest") is still a yes.
- **Without AI** she now understands the five examples of the prompt. `reserve.ts` makes the same kind of reading the AI gives, and `judge` checks it. The older rules for plain requests still go first. I did not take them out, because they are well tested. So there is one way of checking, but still two of reading.

### What 60 real answers showed (Nvidia only)

All 39 old messages were asked, and 5 of the 9 old conversations. I read every answer. Repaired:

- "My whole day got messed up, can you fix it" planned the day again **without asking**, after I had made the instructions clearer. Now the code asks first, whatever the AI says.
- "Put a movie there at 8", after "am I free tomorrow evening", went to today. Now it is the day that was talked about.
- "Today, after dinner" for chemistry also wanted to add a goal. That is left out.
- "How much did I read this week" only saw two days back. Now she gets the week since Monday.
- "Should I skip gym?" gets an opinion now. Answers are shorter and have no dashes. A paused goal and something to remember get more than "Done."

After the repairs: 39 of 39 messages and 5 of 5 conversations right. For "how much did I read this week" I made the check less strict: "twice, Monday and Tuesday" now counts, where it wanted the hours.

The instructions changed after most of these answers. After the last change, two examples taken out to stay under 2,500 tokens, only one message was asked. An ordinary message now measures 2,467 tokens.

**Not asked:** the conversations "locked-no", "another-day", "test" and "taken".

### Tests

- 83 new tests in `coach-second-look.test.ts`: every point with right and wrong AI answers and without AI, the table of section 1 with and without "Another time" in between. The random weeks of Prompt 103 ran again.
- `npm test`: 2133 passed. `tsc --noEmit`: clean. Production build in a copy: ok.
- All saved real answers of Prompt 103 (75 messages, 12 conversations) through the code after sections 1 to 5: all right, no new calls.
- In the browser at 1280 and 390 with every AI off: his conversation, "Another time", "no, studying at 8", "yes", "move lunch", "swap". Pictures `104-….png` in `prompt-queue/reference/check/`.
- `npm run check-ai -- --short` asks only the short question.

### Known and left

- "My friend is coming over tonight", "around 8": she answers "Reading's at 20:00. 21:00 is free, want that?" without saying that it is about the visit.
- "I need to study chemistry": the AI of Nvidia suggests a goal instead of asking when.

## 35. Last check of the night

Prompt 105, 31 December 2026, from 03:35 IST.

### Real AI, with the final instructions

- **Google (`gemini-3.1-flash-lite`), 20 calls:** Aarav's messages and the list of the prompt. All 12 messages and his conversation are right after repairs. On the first try 11 of 12 were.
- **Nvidia, 30 calls:** the service was silent from 03:38 until about 05:08, also for a plain short question, and slow after that. About half of the calls got no answer. Asked and right: "move gym to 6", "kal ka gym shift kar do", "should i skip gym today", and the conversations "test" and, after a repair, "locked-no". **Not asked:** "another-day", "taken" and the rest of the list.
- While Nvidia was silent, the code did "move gym to 6", "kal ka gym shift kar do" and "cancel reading tonight" by itself. "Move gym to 6 and cancel reading tonight" it cannot do without an AI.

Repaired:

- **"No leave guitar where it is" moved the guitar** and put the reading back, when no AI answered at that moment. The code took it for "no, I meant guitar". Now nothing moves, also when an AI says it should, and also for "keep guitar" and "don't move guitar".
- "Add dentist friday at 5" went on the to-do list, and the time was lost. A task with a clock time now becomes a block, unless they say "list".
- "Should I skip gym today" got "it's up to you". One example in the instructions now shows an opinion. It took the place of the example about the friend in Delhi. That message was asked again and is still right.
- One message ("should i skip gym") and "my friend moved to delhi" were asked with the very last instructions. The others were asked one or two small changes earlier.

### Small ones

- "Around 8" for a friend who comes over: "Reading's at 20:00. Your friend's visit fits at 21:00, want that?" Whatever is not named in the newest message is named in the answer.
- Lengths of an hour or more are told in hours: "An hour and a half fits at 13:30 today", "5 hours fit at …". Also "45 minutes instead of 2 hours".
- "I can't do gym tomorrow" offers "Another time", not a second one.
- "I need to study chemistry": "I'd add Chemistry at 17:30 today. Should I?", also when the AI reads a goal or a task. A goal is only made at once when they say "goal". With "3 times a week" she asks whether to make it one.

### Tests

- `npm test`: 2174 passed, with the random weeks. `tsc --noEmit`: clean. Production build: ok, in a copy and in the repo.
- Twelve new messages in the exam (`--only=try`).

## 36. "Another time" as a button, and "later on Saturday"

Prompt 106, 31 December 2026, in the afternoon. No call to a real AI service.

### 1. The button (`7a449f2`)

- `.chat-button` in `globals.css`: the size, corners, line, edge and icon of the prompt, in `--chat-surface` and `--text-primary`. "Do it", or the time she offers, beside it has the same shape and keeps its colours.
- "Do it" on its own, for several changes at once, is as it was: the prompt only named the one beside "Another time".
- Contrast of the text and the line: at least 16.7 in all six looks that were measured. White on "Do it": 5.2, as before.
- The line is 1.5 px on a sharp screen. On a screen with one pixel per point Chrome draws 1 px.

### 2. Later, earlier, not Saturday (`50c8cca`)

- `src/lib/coach/elsewhere.ts` reads these before the AI is asked, so it works the same with a right answer, a wrong one or none. "Later" counts from where the block is now, also after "Another time", after a time they gave themselves, and after a move by hand.
- The day talked about stays: "no, after dinner" and "no, evening" are on Saturday.
- A place where she put the block or offered to put it is not offered again in that conversation. A day they ruled out counts until they name it themselves.
- Nothing later that day: "Nothing's free later on Saturday. Sunday at 15:15 is free, want that?" The block stays where it is until they say yes.
- The place where it is already: "PlannrAI's already at 15:00 on Saturday. When should it be?"
- With words the code does not know, the AI reads it, and `carry-out.ts` still keeps to later or earlier on that day.

### 3. Old buttons (`513e044`)

- `src/lib/coach/old-buttons.ts`. The button goes once a newer answer changed the same block, or the change was undone, on the screen and after a reload. A "Do it" beside it goes too, because it was about the same old place.
- Tapped in another window that still shows it: "That has changed since then. When do you want it?" Nothing moves.

### Tests

- `npm test`: 2374 passed, 200 of them new, with 60 random weeks for "later", "earlier" and "not Saturday". `tsc --noEmit`: clean. Production build in a copy: ok.
- One old test was changed: "no, plannrai at 5" with PlannrAI at 17:00 already now gets "already at 17:00" and a question, not the same answer again.
- In the browser, at 1280 and 390, dark and light, without a background, with Ocean and with solid Copper: pictures `106-….png` in `prompt-queue/reference/check/`.

### Known and left

- After Undo, asking for the same day again gives another time than the one that was undone, because that one counts as turned down.
- Without an AI, "a bit later" only works right after the move, not after another message in between.

## 37. What the chat is about, and casual language

Prompt 107, 31 December 2026, in the afternoon.

### What changed

- **The topic** (`src/lib/coach/topic.ts`) is kept with the day's chat: which block it is about, what she offered or did last, what was turned down, what she asked last. An answer without a name is about that block, also when the AI names another one or none. It ends with another block, "forget it" or a new day, and it is still there after a reload.
- **Short answers** (`casual.ts`, `about-topic.ts`): "no, another day", "sat works", "6?", "later", "idk you pick" are done at once, with Undo. At most one question about a request. Taking something off, or putting it instead of another block, still needs a yes.
- **Examples for the AI** (`examples.ts`, `casual-examples.json`): the six most alike go with each message. An ordinary message stays under 2,500 tokens, and there is no extra call.
- **Her answers** have the day and the time in them: "Moved Studying to 16:15 on Saturday."
- "I've got X at that time" is a no to that time, whatever the AI makes of it.

### Exam: 101 messages she had not seen

The code reads 47 of them by itself, all right. The other 54 went to the AI. "First try" is the first answer to each, before any repair that it led to.

| Said after | To the AI | Right, first try |
|---|---|---|
| an offer | 15 | 11 |
| "Which day?" | 3 | 3 |
| a move | 9 | 7 |
| a yes-or-no question | 3 | 1 |
| "Which one?" | 2 | 1 |
| another question | 5 | 5 |
| nothing | 17 | 14 |
| **all** | **54** | **42** |

- The first 34 had 24 right, less than nine of ten, so I repaired. The next 20, new to her, had 18 right. That is the number to go by: about nine of ten.
- After the last repair, those two and ten others were asked again on another service: 12 of 12.
- The older wrong ones are right now, checked on the saved answers. They led to the repairs, so they are no longer a fair test.
- **Wrong blocks: 2 before the repair, 0 since.** They were "push it a lil" (no AI answered) and "not instead of reading".

Wrong at first, word for word:

| He writes | She did |
|---|---|
| post dinner | moved it to 17:15 today |
| at night pls | took the time she had offered |
| push it a lil | moved another day's Studying |
| ive got football at that time bro | put it exactly there |
| not instead of reading | moved Reading |
| sure reading can go | offered to take Reading off, as a new question |
| the class one | took Maths homework |
| sry missed studying | asked when |
| studying aint happening today | offered to take it off |
| padhai ho gayi | asked back |
| sorry i thought it was a diff one, change it back | moved it to 20:00 |
| that clashes with tuition | "Do you want me to change something, or were you just telling me?" |

Counted as right, but not good, both from the small Groq model: "legend" after a move got "What do you mean by legend?", and "whats the plan today" got "Which part of today do you want to focus on?". Google listed the day.

Calls: 79 of 80. Google 19, large Groq model 16, small Groq model 35, Nvidia 9, all without an answer. I stopped with the large Groq model at 49 of 100 left.

**Google's free day ran out at about 13:10**, and I had made 137 of its 500 calls today, most of them in the night. It was back by 13:33. In between the other services answered in the app.

### Tests

- `npm test`: 2581 passed, 0 failed. `tsc --noEmit`: clean. Production build in a copy: ok.
- New: his chat word for word and the 16 short answers with five kinds of AI answers, longer chats with a reload, two topics after each other, and 60 random weeks with six short answers in a row.
- Old exam on saved answers: 121 of 123 messages and 19 of 19 conversations, the same as before this prompt. "read-week" and "fix" were wrong before too. Two conversations have no saved answer.
- In the browser at 1280 and 390, without an AI: 16 checks, all ok. Pictures `107-….png` in `prompt-queue/reference/check/`.
- Two old tests expect something else now: "Take Gym at 14:00 today off?" instead of "can't tell which one", and the day in "Moved Gym to 20:00 today."
- I found no line in `107-casual.jsonl` wrong. I added 58 of my own, 20 of them for the exam, and left out five examples: four that are also in the exam, and "tmrw", the same as "tmrw?".

### When Donna misreads something

1. Add a line to `src/lib/coach/casual-examples.json`: `{"state": "offered", "said": "what was written", "means": "another time"}`. Copy `state` and `means` from a line that is alike.
2. Say the same thing in other words, and add that to `src/exam/casual-exam.json` in the same form. Never put the same sentence in both.
3. Run `npm test`. It checks that no exam line is among the examples, and that every example ends up right.
4. Run `npm run coach-exam -- --only=casual --casual=code --again`. It is free, and the last lines say which ones need the AI.
5. Ask the AI about the new one only: `npm run coach-exam -- --only=casual-102 --most=<today's calls plus 1>`. The number is its place in the exam file.

## 38. Loading, buffers, the date in the chat, and the weekly review

Prompt 108, 31 December 2026, in the evening. No real AI was called.

### What changed

- **Logo:** a light circles it while the app loads (`globals.css`, the logo layer). It is gone before the logo moves to its place. With reduced motion it does not turn.
- **"Next Week Not Planned"** only shows from Saturday on.
- **Buffer:** one function says whether a place keeps it, `shortOf` in `src/lib/calendar/buffer.ts`. A place with the buffer goes first; without one, the closest place that is free is taken, as before. "Right after reading" still means right after.
- **Chat:** a small pill at the top says the day and time of the topmost message (`ChatWhen.tsx`). Over today's messages it goes 2 seconds after the scrolling. Where a note says the same, only the note shows.
- **Weekly review:** loading and page share one frame (`review-frame.tsx`), so the heartbeat and its sentences go on instead of starting again. Parts fade into each other (`review-parts.tsx`). A late text from the AI does not push anything that is on the screen (`steady.tsx`); if it is longer than its place, there is a "Read on" button. That button is new.

### Buffers, measured

| Where | Checked | Too close although there was room |
|---|---|---|
| Moving a block, buffers 5, 10 and 15 | 1,500 random weeks, 3,699 changes with room | 0 |
| "A bit later", "a bit earlier" | 600 weeks, 436 with room | 0 |
| Days the AI wrote for "plan today" | 200 days | 0 |
| Planning a week, balanced | 200 weeks in two variants, 8,385 goal blocks | 1,609 before, 0 now |
| Planning a week, recovery | the same, 4,296 goal blocks | 1,648 before, 0 now |

- 324 more changes had no place with room and got the closest free one. In the planned weeks that is 216 blocks (balanced) and 36 (recovery).
- "Momentum" plans tightly on purpose and was left as it was.
- In recovery weeks, blocks less than 45 minutes apart went from 472 to 503 pairs. That is the cost of keeping the buffer.

### Expected times that changed in the tests

All of these moved only because of the buffer.

- Conversations: gym after lunch 14:15 to 14:30; the friend's visit, Reading and History 21:00 to 21:15; Gym with a taken time 18:00 to 18:15; an hour and a half 13:30 to 13:15; gym after reading 21:00 to 21:15; "Dinner's at 19:00" 20:00 to 20:15; "no, after dinner" 19:30 to 19:45; Friday's Dinner 17:30 to 17:15; Lunch 12:15 to 14:15; Dentist 08:15 to 08:00; Gym instead of Reading 20:00 to 20:15; Reading after Assignments 19:00 to 19:15; Gym beside a commitment 18:45 to 19:00; Guitar and Gym 19:00 to 19:15; planning around a moved block 14:00 to 13:45; the third offer for Saturday evening is on Sunday now. In the later-on test, Reading on Saturday starts at 16:10 instead of 16:00.
- Writing a week: 10:30 to 10:45, 10:00 to 10:15, 17:00 to 17:15, and the 23rd from 07:30 to 12:15. In two tests the week itself was changed so that they still test the same thing.
- Studying 12:00 to 11:45, Essay 14:00 to 14:15, Sketching and Chemistry 18:00 to 18:15. The saved example of a whole planned week was made again.
- Saved answers: "put assignments after gym tomorrow" 16:00 to 16:15.

### Tests

- `npm test`: 2628 passed, 0 failed. `tsc --noEmit`: clean. Production build in a copy: ok.
- Old exam on saved answers: 121 of 123 messages and 19 of 19 conversations, as before. "read-week" and "fix" were wrong before too; two conversations have no saved answer. Casual messages that need no AI: all right.
- Weekly review in the browser, 1280 and 390, dark and light, slow, middling and quick, looked at in every frame: 132 checks ok. Never empty, one heartbeat, nothing jumps. Text arriving late at four places of the page: 57 ok. Line breaks at 1280, 390 and 320: 36 ok.
- Chat with messages of five days: 18 ok. At 70 places the pill and a note were never both there, and never both missing. The chat is not drawn again while it scrolls.
- The browser found three mistakes that are repaired: the heartbeat dropped while the numbers came in, on a phone the next part did not begin at its top, and "Read on" in the wins left the box around it cut off.

### Known and left

- "Semi-Automated" cannot be pressed any more when there is nothing to choose. Before, it led to an empty page.
- When the AI's text is shorter than its place, a gap stays under it until the page is opened again. The other choice was that everything below jumps up.
- Not changed, because nothing on the screen uses them: `GoalScheduler`, `lib/scheduling/week-service.ts`, `week-orchestrator` and `scheduler-service`. They do not know the buffer.
- Also from before: the server ignores the choice "how to solve it" in the window about a conflict.
- Not tested: a real iPhone.

## 39. Donna finds the time herself

Prompt 109, 31 December 2026, in the evening. After "missing sitesmith today" she asked when, twice. Now she moves it and says so in one sentence.

### What changed

- **The code decides whether there is anything to ask, not the AI** (`by-herself.ts`). When the AI asks back, or none answers, the code reads which block or goal it is and what should happen. A question about a day, a time or a length never reaches the chat (`asks-when.ts`).
- **"Missing", "can't", "no time for", "aint happening", "aaj nahi hoga" with a day** mean: not on that day. One file knows these words (`not-then.ts`), and everything that reads a message uses it.
- **A goal without a block** gets one, as long as the goal says per day: "SiteSmith wasn't on your calendar, so I put it in at 17:00 tomorrow."
- **A taken time:** within an hour on the same day she takes the nearest free place and says why. Further away stays an offer.
- **Moving one block that was named** needs no "Should I?" any more. "No" after a move looks for another time. "Yes" after a move gets "It's done already."
- **"Another time" is under every place she found.** "Add a second one instead" used to push it out; now both are there.
- **Every answer about one block or goal** sets what "it" means, also when no AI answered.
- The AI's instructions say that the app finds the time. Four examples that taught a question teach talk now, and four new ones teach a move.
- Sections 2, 3 and 4 are in one commit, because they change the same lines.

### What she can still ask

| When | What she says |
|---|---|
| Two or more blocks fit equally well | "Which Gym, the one at 15:00 today or 15:00 tomorrow?", "Do you mean Studying, 08:00 tomorrow?", "What should Gym trade places with?" |
| Nothing is named and there is no topic | "Which block do you mean?", "Nothing's open right now. What should I change?" |
| The name is no block, goal or task | "I can't find … What is it called?" |
| Something comes off that they did not ask for | "Put Gym at 19:45 tomorrow instead of Reading?", a locked block, a block that is over, a whole goal |
| Something the AI wants and they did not write | "I'd add Chemistry at 17:45 today. Should I?" |
| The free place is more than an hour away, on another day, or shorter | "Reading's at 20:00. 21:15 is free, want that?", "Want 45 minutes of Gym …?" |
| A weekly commitment without times | "From when to when is Choir, and on which days?" This is the only question about times |
| Several blocks at once, or a habit | The plans with "Do it", "Want it in the evenings from now on?" |

In plain talk the AI may still ask a friendly question ("what's making it rough?"), but never about a time.

### Tested

- `npm test`: 3758 passed, 0 failed. `tsc --noEmit`: clean. Production build in a copy: ok.
- **His chat** in four set-ups with 13 kinds of AI answers, and about 75 other sentences.
- **The rule over everything:** after every test, all answers of Donna are checked for a question about when (`never-asks-when.ts`). Also 400 random weeks, and 274 saved answers of real AIs, each on four messages: 0 such questions.
- **Wrong blocks:** 0 in the random weeks and in the old exam. The old exam has 121 of 123 messages and 19 of 19 conversations right, as before; five of its questions expect the new behaviour now.
- **In the browser** at 1280 and 390, with an AI that always asks back: 36 checks ok.

### Real AI: 40 of 40 calls, 10 of them to Google

- 37 answers came. Nvidia did not answer three times, so its share went to Groq.
- **The AI asked back 0 times.** What went wrong was how the code read its answers.
- First try: 12 of 20 changes and 14 of 17 talk messages right. Three talk messages changed something ("my brother cant make it to guitar today", "gym tomorrow scares me", "the project with riya stresses me out"). After the repair all 37 are right, on the same saved answers. No new sentences were left to check that with, so expect some new wordings to go wrong still.
- Three of the 20 talk messages were never sent to a real AI, because the calls had run out.
- **With an AI that only asks back,** the code alone got 4 of 20 wordings right that it had not seen, and 8 of 20 after the repair. For the others it mostly says "I've left Gym as it is. Say "move Gym" and I'll find the time."

### Expectations in the tests that changed on purpose

- "… is free, want that?" within an hour is a change now: Gym 17:15, 17:45 and 13:15, Reading 08:00, History 18:15.
- "… When should it be?" and "That has changed since then. When do you want it?" are gone.
- "Do you want me to change something, or were you just telling me?" is "Noted. Your calendar stays as it is. If you want it moved, say so and I'll find the time."
- "i cant do gym tomorrow because my cousin comes" and "reschedule gym on friday" are done without an AI.
- After "put reading on Friday morning" there are two buttons.

### Known and left

- When a place on an offer was taken in the meantime, she still offers the next one. Changed in section 40.
- "Can't do gym today", with gym only on another day: she says where it is and that there is none today. She does not add one.
- "My whole day got messed up can you fix it" can still get the AI's own question "What happened?". It was like that before.

## 40. A second look at Donna

Prompt 110, 31 December 2026, 23:31 to 00:05 on 1 January 2027.

### What changed

- **Later is not deleting.** "Skipping sitesmith tonight, put it some other time" moves it to another day, whatever the AI answers and also without one. This is checked at the one place where blocks come off (`carryOut`). A removal only goes through when nothing else in the message points at another day or at doing it again. Reasons ("i have an exam tomorrow") and more days to skip ("and tomorrow") don't count.
- **The next message counts too.** After "skip sitesmith tonight", "put it some other time" brings it back and moves it. "Do it tomorrow instead" as the answer to "Which Guitar?" used to delete tomorrow's one; the random weeks found that.
- **A question of the AI about a time shows that it read a change.** If the message names one thing and is not plain talk, she moves it, not on the day that was refused.
- **When she can't tell:** "I've left SiteSmith where it is." with the button "Move it". The sentence that said what to type is gone.
- **Talk stays talk:** "sitesmith has a new logo" and the others change nothing. Several patterns are gone or narrower. A to-do is no longer made out of "guitar needs new strings".
- **A button whose place was taken** takes the nearest free one within an hour and says why. The core rules are still checked before anything changes.
- **Weekly review:** 5.8 px before each priority mark and 6 px after it. In the daily review the marks are in a column of their own, so there was nothing to fix.

Sections 1 to 3 are in one commit, because they are decided in the same place.

### Tested

- `npm test`: 4675 passed, 0 failed. `tsc --noEmit`: clean. Production build in a copy: ok. In the browser at 1280 and 390: 26 checks ok.
- 30 new changes and 30 new talk messages, each with six kinds of answers. 400 more random weeks in which something is put off and the AI always deletes: nothing lost, no wrong block.
- Old exam on saved answers: 121 of 123 and 19 of 19, as before, with no wrong change.

### How often she is right with words she has not seen

| Messages, each set new when it was asked | Right |
|---|---|
| Real AI, 30 of 30 calls (8 to Google), before any repair | 24 of 29: changes 10 of 14, talk 14 of 15 |
| Made-up AI that asks "when?", after the first repair | changes 7 of 15, talk 11 of 15 |
| The same, after the second repair | changes 14 of 20, talk 9 of 10 |
| Made-up AI that always deletes, "not now but later", before the last repair | 4 of 10 kept |
| The same with ten other sentences, after it | 9 of 10 kept, and 6 of 6 real cancellations still came off |

One of the 30 calls got no answer from Google (503). The sentences of the last three sets were chosen to be hard. After the repairs there were no calls left, so the real AI has not been measured with the final code.

### Known and left

- With unusual wording she still misses changes, mostly by leaving the block with "Move it" under it. Sometimes plain talk moves a block when the AI asks for a time ("new year new gym"). Undo is under it.
- "Take guitar off today, next one can be longer" takes it off. I read that as wanted.
- "Could I cancel gym today and do it tomorrow instead" moves it without an AI now. A test expected no change there.
- While I worked, a new test file of mine overwrote the older `coach-second-look.test.ts`. I noticed it from the number of tests and restored it from git before the first commit.

## 41. The new logo, everywhere

Prompt 111, 1 January 2027, 02:40 to 03:05.

### What changed

- **The logo stands on the page**, without a ball, tile or square: loading, sign-in, error pages, the menu open and closed (28 px), the bar on a phone (22 px), the offline page, the page when the styles did not load, and the footer of the front page. Its colours are in one place in `globals.css` and change at once with the mode. The two pages that work without that file have their own copy, and a test compares them with the kit.
- **The page when the styles did not load** follows the mode now. It was always dark.
- **On the front page** it is in the dark ball, in every mode. On the way into the app the ball fades and the mark grows to its own size.
- **The browser tab** and the picture for the iPhone's home screen follow the mode, also "System". New pictures for Android, notifications and shared links.

### What the icon on the home screen can do

| Where | What happens |
|---|---|
| Browser tab | changes at once with the mode |
| iPhone | takes the picture of the mode that is on when the app is added, and keeps it |
| Android | always the light tile. With "themed icons" on, the phone colours it for light and dark itself |

An iPhone that has the app already shows the old icon until the app is removed from the home screen and added again, after this is published.

### Decided on the way

- In light mode the mark keeps its light colours until the dark front page is gone, and then turns to the darker ones within a quarter of a second. On the dark sky the dark blue would hardly be seen.
- `favicon.ico` moved from `src/app` to `public`, same address. Next.js would otherwise put it in every page beside the icons that follow the mode.
- `icon-192.png` and `icon-512.png` with the old logo are still in `public/icons`. Nothing in the app uses them, but a phone with the old version may ask for them. They can go some weeks after publishing.

### Tested

- `npm test`: 4684 passed, 0 failed. `tsc --noEmit`: clean. Production build in a copy: ok, and no old star or `/logo.png` in it.
- In the browser at 1280 and 390, light, dark and "System": 42 checks ok. All icon addresses answer without being signed in, with the right size and type.
- The way in, picture by picture: to the sign-in, to Home, opening the app, from the end of the front page, and with reduced motion. One logo at a time, right colours from the first picture. The ball of the front page and the one that takes over are in the same place to a tenth of a pixel; drawn on a phone the mark differs by half a pixel.
- Found on the way: with reduced motion the ball was there twice for a few pictures, and a first version of mine broke the page for missing styles. Both fixed.
- Not tested: a real iPhone or Android phone, Safari and Firefox.

## 42. The front page as in Aarav's picture

Prompt 112, 1 January 2027, 03:05 to 03:25.

- **The title** is his own lettering, drawn in the page, so no font has to load. Screen readers and search engines still read "PlannrAI".
- **The ball, the texts and the button** are where they are in the picture. At 1600 by 834 everything named in the prompt is within 6 px; the ball is 4 px further right than in the picture, because it is exactly in the middle of the page. `112-side-by-side.png` has one half of each.
- **The orbits and the icons on them stay as they were.** In the picture the orbits have other sizes. The prompt says to keep the ones that are there.
- **The same in every mode:** dark, light and "System", whole page, compared point by point with the movement stopped, no difference at all. The space behind the page and the scroll bar were light in light mode before.
- **From the home screen of an iPhone** the title keeps clear of the clock.

Tested: seven sizes from 320 by 568 to 1600 by 834, light and dark, without overlap, cut or sideways scrolling. The way in and back in both modes and with reduced motion: no flash, the page comes back as it was, the opening plays once per visit. Pictures per second as before: 60 on the phone size, 19 to 20 at 1280 in my test browser, which has no graphics card. The largest text appears after 1.6 s and 1.8 s, as before. `npm test`: 4686 passed. `tsc --noEmit`: clean. Production build: ok.

My first commit of this had one failing test, because the test expected a wrong class name. The test is corrected in the commit of this report; the page did not change.

## 43. Checks and repairs after the logo and the front page

Prompt 113, 1 January 2027, 03:25 to 05:15.

**Repaired**

- **A block that cannot go somewhere now says why** (`c7acac5`): `Already there: "Lunch", 14:00 to 14:45, and "Gym", 15:00 to 16:00.` The same when adding a block and when changing its time. The block goes back and the calendar stays as it was, tried at 1280 and 390. The window with choices and the way to the coach, which never ran, are gone, with three files. On a phone nothing is added by a tap in the calendar, so there it was tried by dragging and by changing the time.
- **The day where the user lives** (`20c044e`): what every AI is told about "today" and "tomorrow", the part of the day in the "next move", and the sessions offered for a goal used the clock of the server. In India that is yesterday until 05:30. Tested at 02:00 in Kolkata and 20:00 in Los Angeles; five tests fail without the repair. Not changed, because they were right: `context-engine.ts`, `optimize-day.ts` and lines 152 and 1036 of `patch-service.ts`.
- **Twelve unused pictures** (`e58d18b`) are gone from `public/`, about 3.7 MB. `edge-test.html` stays for the iPhone. The old `icon-192.png` and `icon-512.png` stay too: the notification function that is published asks for them.
- **Light mode** (`5d55b17`), measured on the screen:
  - The privacy policy and the terms were dark grey on a dark card, about 2 to 1. Now they have light words on the same card, in both modes.
  - The window with the plan for a goal was see-through over black, 1.1 to 2.8. It is solid now.
  - Pale words in every window, the first steps, Home and the calendar have a darker shade of the same colour, at least 4.5.
  - A test finds new pale words that have no darker shade.
- **Small things** (`2207097`): on a phone in dark mode a tap in the first steps could push the page 31 px sideways, and it stayed there, cut off at the left. The tick in the green message was green on green. The line under the name of a block without a pillar was black. The handle of a note had no name for screen readers.

**111 and 112 again:** both read once more, nothing to repair. The logo has the right colours, shape and place on 18 pages at two sizes while the mode changes to and fro, and so does the tab icon. An app with the old service worker gets the new files, without a broken picture, and shows the new logo offline.

**The whole app:** 24 addresses, light and dark, at 1280 and 390: no error in the console, no failed request, no missing picture, no sideways scrolling. Nearly every button was pressed once; none does nothing. The everyday flows work: first steps to a planned week, block done, time, delete, plan a week, goals from new to deleted, settings after loading anew, signing out and in as somebody else, Donna, a photo behind the chat, both reviews. With an answer of 500, without a connection and with a slow one, each of the 9 main pages says what is wrong and works again after "Try again": 144 checks.

**Donna and the planner:** the same numbers as in section 40. Old exam 121 of 123 and 19 of 19, casual sentences 50 of 50, no wrong change. 800 other random weeks: nothing lost, no wrong block. 3,699 moves with room for a buffer: none without one.

**Found and left alone**

- A block that is marked done or incomplete cannot be taken back; both buttons are off then. After deleting a block there is no Undo either. Both would be new features.
- White words on the bright orange buttons in dark mode have 3.3 to 1, and the small grey lines on the sign-in page and in some places of the dark mode 3.7 to 4.3. That is the look of the dark mode.
- The red error texts on the pages for signing in and for a new password are pale in light mode, 2.4 and 3.2. Those pages were off limits in earlier prompts, so I did not touch them.
- "Coming Soon" and "Habit Stacks" on Home are faded on purpose; that card is one of Aarav's open questions.
- In the first steps, "Plan Week" can be tapped while the options are still being drawn. It then says "please complete this sequence" for three seconds.
- `api/calendar/block-status/route.ts` and `behavior-service.ts` write when something was done by the clock of the server. Off limits.
- Nobody uses these any more: `routine-card`, `goal-strategy-modal`, `patch-preview-modal` with `use-patch-pipeline`, `commitment-modal`, `clear-goals-dialog`, `deviation-classifier`.

**`npm audit`, packages in use:** 5 reports, 3 serious, all three through `sanitize-html` 2.17.5 and its `domutils`. The reports are about searching in a parsed page; `sanitize-html` does not call `domutils` itself. The repaired version is 2.19.0, a step in the middle number, so it was not updated. `glob` (2 moderate) is listed in `package.json`, but no code uses it.

Tested: `npm test` 4708 passed, `tsc --noEmit` clean, production build ok in a copy. The linter reports the same old errors as before in the files that were touched, none new. No real AI was called, and everything ran on a made-up account and database. Not tested: a real phone, Safari, Firefox, the real sign-up.

Pictures in `prompt-queue/reference/check/`: `113-before-windows-light.png`, `113-before-pages-light.png`, `113-after-light.png`.

## 44. A second look after the logo, the front page and the checks

Prompt 114, 1 January 2027, 05:20 to 05:45.

**"On Thursday", said on a Thursday** (`1811efe`). "Reschedule guitar on thursday" moved today's Guitar to next week, and in "on thursday to saturday" the Saturday was lost.

- The day a block is on now says which block, also when that is today. It is a place only when the words say so: "to thursday", "put it on thursday", "thursday instead". The code for it is `daysOfIt` in `which.ts`, and `held.ts` takes those days out before anything looks for a place.
- A day right before the name ("wednesday's reading", "wednesday ka reading") is never a place, whichever block the AI took.
- "Next thursday" is only next week's, so "cancel next thursday's guitar" can no longer mean today's.
- One today and one next Thursday: she asks which one. Now also when today's is over; before, she took next week's.
- The check behind it: a day of another week counts as named only when the message says it. This sits in `move` in `carry-out.ts`, before `brokenRule`. `brokenRule` itself did not change.
- "Extend guitar by 30 minutes" moved it half an hour later. Now it gets longer.

Tested: the table on all seven weekdays, in the morning and at night, ahead and over, with six kinds of AI answers; taking off, swapping, making longer, "can't", "tonight's" and Hinglish; 1,000 random weeks: no wrong block, nothing in next week unasked. 488 of the checks in the two new test files fail on the old code. Old exam 121 of 123 and 19 of 19, casual sentences 50 of 50, no wrong change: as before. The buffer tests pass.

**Light mode** (`9f1301c`)

- The windows for planning a week and a day are solid in light mode. The same for adding a goal, and for the window in the first steps. Three windows that nobody opens at the moment got it too. In dark mode nothing changed.
- The red errors on the pages for signing in, a forgotten, a new and a first password have a darker red in light mode, at least 4.5 to 1. Only the colour changed. The green messages on the password pages have the same pale kind of colour and were left, because only the red ones were asked for.

**`sanitize-html` was not updated.** 2.19.0 needs Node 22.12 or newer, and this computer has 20.20. It also brings six other packages with it and removes one, so the lock file would change more than that line. The notes were therefore not compared. To do it later: first Node 22 here and on Vercel, then the update.

Tested: `npm test` 6264 passed, `tsc --noEmit` clean, production build ok in a copy. No real AI was called, and everything ran on made-up accounts. Not tested: a real phone, Safari, Firefox, the real sign-up.

Pictures in `prompt-queue/reference/check/`: `114-light-1280.png`, `114-light-390.png`, `114-dark-1280.png`, `114-dark-390.png`, `114-password-errors.png`.
