/**
 * "Order this drink": the words and links for sharing one recipe with
 * another member. The link is the recipe page itself, which only members can
 * open (src/proxy.ts sends anyone signed out to sign in, then back to it), so
 * nothing copyrighted travels in the message: just the drink's name and the link.
 */

export function drinkShareText(name: string): string {
  return `Can I order a ${name}? 🍹`;
}

/** A prefilled text message. "sms:?&body=" works on both iPhone and Android. */
export function drinkSmsHref(name: string, url: string): string {
  return `sms:?&body=${encodeURIComponent(`${drinkShareText(name)} ${url}`)}`;
}

/** A prefilled email in the default mail app. */
export function drinkMailtoHref(name: string, url: string): string {
  const subject = `Order: ${name}`;
  const body = `${drinkShareText(name)}\n\nHere's the recipe on Equal Parts:\n${url}\n\n(You'll need to sign in to see it.)`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Whether a sign-in "next" path is a recipe someone sent you. */
export function isSharedDrinkPath(next: string): boolean {
  const path = next.split(/[?#]/)[0];
  return /^\/cocktails\/[^/]+$/.test(path) && path !== "/cocktails/new";
}
