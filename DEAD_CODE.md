# Dead code, 24 Dec 2026

A list only. Nothing was deleted.

**How it was checked.** A script followed every import, including `import()` and `require()`, from each page, layout and the middleware. A route counts as used when its address appears in code that is itself used, or in `public/`, `e2e/`, `supabase/functions/`, `vercel.json`, `next.config.js` or `.github/`. It cannot see an address that is put together from variables, or callers outside this repo (a phone widget, a cron job set up elsewhere, a bookmark). Check for those before deleting a route.

## Routes nothing calls (44)

- `/api/ai`: `context`, `daily-insight`, `decompose-goal`, `health`, `intake`, `morning-briefing`, `optimize-habits`, `suggest-goals`, `translate`
- `/api/analytics`: `overview`
- `/api/behavior`: `log`
- `/api/calendar`: `add-block`, `anchors`, `conflicts/resolve`, `conflicts`, `preview-patch`, `resolve-conflict`, `update-block`
- `/api/data`: itself
- `/api/deviation`: itself
- `/api/goals`: `auto-schedule`, `check-conflicts`, `decompose`, `execute`, `generate-strategy`
- `/api/habit-stack`: `[id]/toggle`, itself
- `/api/habit-stacks`: `[id]/complete`, `assist`, `generate`, `save`
- `/api/health`: `ai`
- `/api/home`: `reality-intake`
- `/api/intent`: itself
- `/api/next-move`: itself
- `/api/profile`: itself
- `/api/routines`: `apply-to-calendar`, `generate`
- `/api/schedule`: `sync`, `undo`
- `/api/settings`: `ai-usage`, `apply`, `preview-regenerate`
- `/api/weekly-review`: `summary`

`/api/data` exports and deletes the signed-in user's data. Before removing it, check that the account page offers both another way.

## Files only those routes use (10)

- `src/lib/agents/`: `context-builder.ts`, `orchestrator.ts`
- `src/lib/agents/core/`: `base-agent.ts`, `types.ts`
- `src/lib/agents/planner/`: `planner-agent.ts`
- `src/lib/agents/regulator/`: `regulator-agent.ts`
- `src/lib/agents/scheduler/`: `scheduler-agent.ts`
- `src/lib/agents/validator/`: `validator-agent.ts`
- `src/lib/user-state/`: `state-engine.ts`, `state-service.ts`

## Files nothing uses (74)

- `src/components/`: `ai-insight-card.tsx`, `ai-suggestion-chip.tsx`, `deviation-classifier.tsx`, `goal-interpret.tsx`, `habit-grid.tsx`, `habit-stacks.tsx`, `next-move.tsx`, `reality-intake.tsx`
- `src/components/calendar/`: `agenda-view.tsx`, `calendar-layout.tsx`, `conflict-resolution-modal.tsx`, `control-stack.tsx`, `daily-grid.tsx`, `patch-preview-modal.tsx`, `proactive-inbox.tsx`
- `src/components/goals/`: `clear-goals-dialog.tsx`, `commitment-modal.tsx`, `goal-strategy-modal.tsx`, `strategy-option-card.tsx`
- `src/components/habit-stacks/`: `habit-stack-modal.tsx`, `habit-stack-tile.tsx`, `habit-stack-wizard.tsx`
- `src/components/home/`: `habit-stacks.tsx`
- `src/components/navigation/`: `tab-bar.tsx`
- `src/components/pwa/`: `service-worker-register.tsx`
- `src/components/routines/`: `routine-card.tsx`
- `src/components/settings/`: `context-debugger.tsx`, `status-panel.tsx`, `usage-gauge.tsx`
- `src/components/todos/`: `SortableColumn.tsx`, `SortableTodoItem.tsx`
- `src/components/ui/`: `CobeGlobe.tsx`, `ComingSoon.tsx`, `SimpleGlobe.tsx`, `button.tsx`, `energy-gauge.tsx`, `error-boundary.tsx`, `glass-toggle.tsx`, `real-time-indicator.tsx`, `skeleton.tsx`
- `src/components/ui/modals/`: `undo-toast.tsx`
- `src/hooks/`: `use-capacity.ts`, `use-coach-analytics.ts`, `use-patch-pipeline.tsx`, `use-schedule-watchdog.ts`
- `src/lib/ai/`: `goals-strategy.ts`, `prompts.ts`, `run-ai.ts`
- `src/lib/calendar/`: `conflict-resolver.ts`, `meal-planner.ts`, `operation-logger.ts`, `optimise-week-service.ts`, `plan-week-service.ts`, `scoring-engine.ts`, `types.ts`, `utils.ts`, `week-orchestrator.ts`
- `src/lib/`: `capacity.ts`, `context-service.ts`, `date-safe.ts`
- `src/lib/coach/`: `proactive-checker.ts`
- `src/lib/intelligence/`: `anticipation-service.ts`
- `src/lib/scheduler/`: `conflict-utils.ts`, `scheduler-service.ts`
- `src/lib/scheduling/`: `optimization-service.ts`, `week-service.ts`
- `src/lib/security/`: `encryption.ts`, `index.ts`, `session-manager.ts`
- `src/lib/services/`: `emergency-service.ts`
- `src/stores/`: `agent-store.ts`
- `src/types/`: `calendar-patch.ts`, `todos.ts`, `v1.ts`

`conflict-resolver.ts`, `week-orchestrator.ts` and a few others import each other, but nothing outside the group does. `week-orchestrator.ts` is also used by two scripts in `src/scripts/`.

## Exports nothing uses, in files that are used

Found by searching for each name in the whole repo.

- `src/components/calendar/plan-week-modal.tsx`: `PlanWeekFAB`
- `src/components/calendar/premium-calendar-styles.tsx`: `calendarAnimationVariants`, `getPremiumBlockColors`, `getStatusStyles`, `interpolateTimeProgress`, `useKeyboardShortcuts`, `useSwipeGestures`
- `src/lib/ai/context-service.ts`: `.saveSnapshot()`
- `src/lib/ai/groq-client.ts`: `SYSTEM_CONSTITUTION`
- `src/lib/ai/schemas.ts`: `CoachResponseSchema`
- `src/lib/api-client.ts`: `anchorsApi`
- `src/lib/calendar/calendar-engine.ts`: `.fetchInbox()`
- `src/lib/celebration.ts`: `detectCrisis`, `CRISIS_RESPONSE`
- `src/lib/scheduling/protocol.ts`: `.getWeekModeOverride()`
- `src/lib/security/audit-logger.ts`: `logDataAccess`, `getUserAuditLogs`, `detectSuspiciousPatterns`
- `src/lib/security/input-validator.ts`: `validateEmail`, `validateUUID`, `validateCoachMessage`, `sanitizeObject`, `sanitizeForAI`
- `src/lib/security/security-headers.ts`: `applySecurityHeaders`
- `src/lib/services/behavior-service.ts`: `.computePatterns()`
- `src/lib/services/memory-service.ts`: `.getRelevantFacts()`
- `src/lib/utils.ts`: `formatDate`, `formatTimeString`, `calculateProgress`
- `src/stores/index.ts`: `useCoachStore`
- `src/lib/weekly-review/window.ts`: `isReviewWindowOpen` is only used by its own test

Inside files:

- `src/lib/calendar/ai/plan-week.ts`: `exclusionsByDate` is filled and never read
- `src/lib/calendar/calendar-engine.ts`: `applyPatch` has no caller
- `src/lib/services/patch-service.ts`: `calculateInversePatch` has no caller (`buildInversePatchFromOps` replaced it)

## In the repo root

No code, script or config refers to these by name.

- **Scripts that talk to the real services when run:** `test-*.ts`, `test_*.ts`, `test-delete-auth.js`, `test-drop-constraint.ts`, `test-login.spec.js`, `scratch_schema_check.ts`. They were not run. `test-delete-auth.js` deletes a real account, `test-drop-constraint.ts` changes the schema, and `scratch_schema_check.ts` tries an insert.
- **One-off helpers:** `check-image.py`, `mask_earth.py`, `mask_earth_hard.py`, `debug-page.js`, `get-html.js`, `run-test.js`, `screenshot.js`, `screenshot2.js`, `style-check.js`, `verify.js`
- **Old pages and output:** `new_landing_page.tsx`, `pr128_page.tsx`, `output.html`, `dev.log`, `server.log`, `push_out.txt`, `ai_stress_report.json`, `cta_audit.json`, `knip-report.json`, `knip_text_report.txt`
- **`package.json`:** `test:memory`, `test:interventions`, `test:briefing` and `test:ai` run files in `scripts/` that do not exist.
