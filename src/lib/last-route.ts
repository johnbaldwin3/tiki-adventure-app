/**
 * Remembers the page a taster was on in the home-screen app, so that when the
 * phone has closed the app in the background, tapping the icon opens where
 * they left off instead of the home list.
 */

export const LAST_ROUTE_KEY = "equal-parts:last-route";
/** Set for the life of one app window, so only its first page load can restore. */
export const LAUNCHED_KEY = "equal-parts:launched";
/** Older than this and the taster has moved on: open the home list as usual. */
export const LAST_ROUTE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export type LastRoute = { href: string; at: number };

/** Pages that make no sense to land back on: sign-in, sign-up and one-time links. */
const SKIP_PREFIXES = ["/login", "/signup", "/forgot-password", "/reset-password", "/auth", "/join", "/welcome", "/next"];

/** Whether a page is worth reopening later. Only same-app paths, never the home list itself. */
export function isRestorable(href: string): boolean {
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  const path = href.split(/[?#]/)[0];
  if (path === "/") return false;
  return !SKIP_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
}

export function parseLastRoute(raw: string | null): LastRoute | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object") return null;
    const { href, at } = v as Record<string, unknown>;
    if (typeof href !== "string" || typeof at !== "number" || !Number.isFinite(at)) return null;
    return { href, at };
  } catch {
    return null;
  }
}

/**
 * Where a fresh launch should go, or null to stay put. A launch is restored
 * only when it opened on the home list (the icon's start page), the saved page
 * is still a real app page, and it was saved recently.
 */
export function restoreTarget(saved: LastRoute | null, launchedOn: string, now: number): string | null {
  if (!saved) return null;
  if (launchedOn.split(/[?#]/)[0] !== "/") return null;
  if (!isRestorable(saved.href)) return null;
  const age = now - saved.at;
  if (age < 0 || age > LAST_ROUTE_MAX_AGE_MS) return null;
  return saved.href;
}
