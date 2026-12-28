# QUICK PROMPT: Rebalance the Settings layout + remove Personal Rules

Two small changes to `src/app/app/settings/page.tsx`. Visual/structural only — no preference logic, no API changes, no component internals rewritten.

## Problem (verified)

The page is `grid grid-cols-1 lg:grid-cols-12 gap-8` (~line 164) with:
- **Left `lg:col-span-4`**: Account, Accessibility, Data & Privacy, Danger Zone — four short sections that end early.
- **Right `lg:col-span-8`**: Core Constraints, Body & Diet, Work Preferences, Commitments, AI Controls, Personal Rules — six tall sections.

The right column is far taller, so everything below Danger Zone is a large empty left region, and the page scrolls much longer than it needs to.

## Change 1 — Remove Personal Rules entirely

- Remove `<PersonalRulesManager />` (~line 191) and its import (~line 20) from `page.tsx`.
- Delete `src/app/app/settings/_components/personal-rules-manager.tsx`.
- **Leave the backend alone:** the `personal_rules` table and its entry in `src/app/api/settings/export-data/route.ts` stay exactly as they are. Nothing in generation or the coach reads personal rules, so this is UI-only removal — do not write a migration, and do not touch the export route (removing it there would break data export).

## Change 2 — Balance the two columns

Switch to **equal-width columns** (`lg:grid-cols-2`, or `lg:grid-cols-12` with two `lg:col-span-6` children) and redistribute the sections so both columns end at roughly the same height, eliminating the dead left region.

Recommended starting distribution — adjust after measuring:
- **Left:** Account · Accessibility · Data & Privacy · Danger Zone · Intelligence (AIControls, incl. Energy Overrides)
- **Right:** Core Constraints · Body & Diet · Work Preferences · Commitments

Then **measure the rendered height of both columns and adjust** which sections sit where until the difference is under roughly 15% of page height. Do not add spacer elements, min-heights, or CSS masonry to fake it — move real sections.

### Constraints while rebalancing

1. **Section internals must not break at the new width.** Everything moving from the 8-wide column into a 6-wide one needs checking — especially Work Preferences (pillar rows with times), Commitments (row layout with edit/delete icons, and the add/edit form), and the theme picker's 3-column grid. No wrapping onto ragged lines, no truncated labels, no horizontal overflow.
2. **Mobile order matters.** At `grid-cols-1` everything stacks in DOM order, so left-column sections appear first. Keep the mobile reading order sensible: account/profile items before deep scheduling preferences. If moving Intelligence to the left column puts it above Core Constraints on mobile in a way that reads oddly, prefer moving a different section instead.
3. Keep the `gap-8` rhythm, all section styling, the floating save bar, and every existing control and handler exactly as they are.

## Scope guard

Allowed: `src/app/app/settings/page.tsx`, deletion of `_components/personal-rules-manager.tsx`. Nothing else — no other settings components edited, no API/schema/export changes. `npm run build` passes.

## Verification

1. Desktop 1440×900: scroll the full page — no large empty left region at any scroll position; both columns terminate within ~15% of each other; total page height is visibly shorter than before.
2. No "Personal Rules" section or "Add Rule" button anywhere; no dead imports; no console errors.
3. Every moved section renders correctly at its new width in **light and dark mode** — specifically check Commitments (list rows + the add/edit form with its time fields) and Work Preferences.
4. 393×852 mobile: single-column stack, sensible order, nothing overflows.
5. Settings still save: change a preference in a moved section → floating save bar appears → save persists after reload.
6. Data export still includes `personal_rules` (untouched backend).
