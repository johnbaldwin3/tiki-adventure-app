"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isRestorable, LAST_ROUTE_KEY, LAUNCHED_KEY, parseLastRoute, restoreTarget } from "@/lib/last-route";

/** True when running as the installed home-screen app, not a browser tab. */
function isHomeScreenApp(): boolean {
  if (typeof window === "undefined") return false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia("(display-mode: standalone)").matches;
}

/**
 * Home-screen app only: remembers the page you're on, and if the phone closed
 * the app in the background, the next tap on the icon reopens that page
 * rather than the home list. Browser tabs are left alone.
 */
export function ResumeApp() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();

  // First page of this app window: maybe jump back to where they were.
  useEffect(() => {
    if (!isHomeScreenApp()) return;
    try {
      if (window.sessionStorage.getItem(LAUNCHED_KEY)) return;
      window.sessionStorage.setItem(LAUNCHED_KEY, "1");
      const target = restoreTarget(
        parseLastRoute(window.localStorage.getItem(LAST_ROUTE_KEY)),
        window.location.pathname + window.location.search,
        Date.now(),
      );
      if (target) router.replace(target);
    } catch {
      // Storage off: open on the home list, as before.
    }
  }, [router]);

  // Every page after that: remember it.
  useEffect(() => {
    if (!isHomeScreenApp()) return;
    const href = pathname + (search ? `?${search}` : "");
    try {
      if (isRestorable(href)) {
        window.localStorage.setItem(LAST_ROUTE_KEY, JSON.stringify({ href, at: Date.now() }));
      } else if (pathname === "/") {
        // Back on the home list on purpose: next launch should start here too.
        window.localStorage.removeItem(LAST_ROUTE_KEY);
      }
    } catch {
      // Storage off: nothing to remember.
    }
  }, [pathname, search]);

  return null;
}
