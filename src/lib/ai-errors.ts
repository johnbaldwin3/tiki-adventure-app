/**
 * Turns what OpenRouter (and the model behind it) sent back into a message a
 * member can act on: what went wrong, and what to try instead. Pure, so it's
 * unit-tested; the server code in src/lib/server/recipe-ai.ts calls it.
 *
 * Messages never include raw error text from the service (it can name keys,
 * models or internals); the full detail goes to the server log instead.
 */

export type ModelFailure =
  /** The request never got an answer (network, DNS, TLS). */
  | { kind: "unreachable" }
  /** Our deadline ran out. */
  | { kind: "timeout" }
  /** OpenRouter answered with an error status (or an error object in a 200). */
  | { kind: "http"; status: number; message: string }
  /** The model stopped early: finish is OpenRouter's normalised reason, native the model's own. */
  | { kind: "stopped"; finish: string; native: string }
  /** An answer came back but wasn't the JSON we asked for. */
  | { kind: "garbled" };

export interface FailureContext {
  /** e.g. "The recipe helper". */
  label: string;
  /** A photo was sent (changes what's worth trying next). */
  hasImage: boolean;
}

const TELL_JOHN = "A retry won't fix this one, so let John know.";

/** Did the model stop because it ran out of room (worth one retry with more)? */
export function ranOutOfRoom(f: ModelFailure): boolean {
  return f.kind === "stopped" && (f.finish === "length" || /MAX_TOKENS/i.test(f.native));
}

export function failureMessage(f: ModelFailure, { label, hasImage }: FailureContext): string {
  const instead = hasImage
    ? "Try a closer photo of just the one recipe, or paste the recipe as text."
    : "Try again with just the one recipe.";
  switch (f.kind) {
    case "unreachable":
      return `${label} couldn't reach the AI service. Check your connection and try again in a minute.`;
    case "timeout":
      return hasImage
        ? `${label} took too long reading that photo. Try again, or try a closer, clearer photo.`
        : `${label} took too long. Please try again.`;
    case "garbled":
      return `${label} got muddled and sent back something unreadable. Try again; if it keeps happening, ${hasImage ? "try a clearer photo or paste the text" : "try shorter text"}.`;
    case "stopped":
      if (ranOutOfRoom(f)) return `That was more than ${label.toLowerCase()} could finish in one go. ${instead}`;
      if (/RECITATION/i.test(f.native)) {
        return `The AI stopped because it would have been copying a published recipe word for word. Use "Or type it in yourself" below to enter it by hand.`;
      }
      if (f.finish === "content_filter" || /SAFETY|PROHIBITED|BLOCKLIST|SPII/i.test(f.native)) {
        return `The AI's safety filter wouldn't read this one. ${hasImage ? "Try a different photo, or paste the recipe as text." : "Try rewording it."}`;
      }
      return `${label} stopped before finishing. Please try again.`;
    case "http":
      return httpMessage(f.status, f.message, label, hasImage);
  }
}

function httpMessage(status: number, message: string, label: string, hasImage: boolean): string {
  if (status === 402) return `The AI service is out of credits. ${TELL_JOHN}`;
  if (status === 401 || status === 403) return `The AI service refused ${label.toLowerCase()}'s key. ${TELL_JOHN}`;
  if (status === 429) return `${label} is busy right now. Wait a minute and try again.`;
  if (status === 413 || /too large|too big|payload/i.test(message)) {
    return "That photo is too big for the AI service. Try a smaller photo or a screenshot.";
  }
  if (status === 400 && hasImage && /image|media|mime|decode|format/i.test(message)) {
    return "The AI service couldn't open that photo. Try a JPEG or PNG, or take a new photo.";
  }
  if (status === 408 || status === 502 || status === 503 || status === 504 || status >= 500) {
    return `The AI service is having trouble right now. Try again in a few minutes.`;
  }
  return `The AI service didn't accept the request (error ${status}). ${TELL_JOHN}`;
}
