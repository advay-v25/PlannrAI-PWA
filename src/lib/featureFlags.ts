/**
 * PlannrAI Pro: "Upgrade to Pro" in the sidebar, its page at /app/pro, and the greyed out
 * "Pro, coming soon" buttons on a goal. While this is off, nothing in the app mentions it.
 */
export const PRO_ENABLED: boolean = false;

export const isPreviewEnabled = (): boolean => {
  // 1. Prefer an explicit opt‑in flag (useful for staged roll‑outs)
  if (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_IS_PREVIEW_BUILD) {
    return process.env.NEXT_PUBLIC_IS_PREVIEW_BUILD === 'true';
  }
  // 2. Fallback: enable in any non‑production build (dev, preview, test)
  return process.env.NODE_ENV !== 'production';
};
