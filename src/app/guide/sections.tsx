import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The guide's content, one entry per section, in reading order. To cover a
 * new feature, add (or extend) an entry here: the page builds the
 * "Jump to" list and the sections from this array. Keep each tip to one or
 * two short sentences, in plain words, naming buttons exactly as the app
 * shows them.
 */
export interface GuideSection {
  /** Anchor for /guide#id; keep it stable once shipped (people share links). */
  id: string;
  icon: string;
  title: string;
  /** One line under the heading: what this part of the app is for. */
  summary: ReactNode;
  tips: ReactNode[];
  /** Optional "Go there" link. */
  link?: { href: string; label: string };
}

const a = "font-semibold text-teal underline underline-offset-2";
const b = (label: string) => <strong className="font-semibold text-ink">{label}</strong>;

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "sign-in",
    icon: "🔑",
    title: "Signing in",
    summary: "No password needed: we email you a code.",
    tips: [
      <>New here? Open the invite link a friend sent you, type your name and email, then enter the code we email you. That&apos;s your account made.</>,
      <>Tap {b("Sign in")} at the top, enter your email and tap {b("Email me a sign-in code")}.</>,
      <>Type the 6-digit code from the email into the same page. (If the email opens in your mail app&apos;s browser, just copy the code back to where you asked for it.)</>,
      <>You stay signed in on that phone or computer until you tap {b("Sign out")}.</>,
      <>Prefer a password? Set one in {b("Settings")}, then use {b("Use a password instead")} under the sign-in box. The code always works too.</>,
    ],
  },
  {
    id: "find",
    icon: "🔎",
    title: "Finding a drink",
    summary: "The home page lists every drink. Narrow it down however you like.",
    tips: [
      <>Pick a collection at the top: {b("Tiki")}, {b("Classics")}, {b("Prohibition")} or {b("All drinks")}.</>,
      <>Search by name, spirit or ingredient. Partial words work (&quot;pina&quot;, &quot;jamaican falernum&quot;).</>,
      <>{b("All / Tasted / Not yet / Originals")} shows everything, only what we&apos;ve tried, what&apos;s left to try, or drinks members made up themselves.</>,
      <>Filter by ingredients (&quot;drinks with lime and falernum&quot;, or &quot;Any rum&quot;), leave out what you&apos;re out of (&quot;No lime&quot;), and filter by style tags like Sour, Spirit-forward, Smoky or Fruity.</>,
      <>Tap a drink for its recipe. The back link takes you to the same spot in the list, filters and all.</>,
      <>Every filtered list is its own link, so you can send one to a friend.</>,
    ],
    link: { href: "/", label: "Browse the drinks" },
  },
  {
    id: "recipe",
    icon: "🍹",
    title: "Reading a recipe",
    summary: "Each recipe card has everything you need to make the drink.",
    tips: [
      <>Make it for more people with {b("1× to 8×")}, and switch amounts between as written, fl oz and ml.</>,
      <>Glass, garnish and method are under the ingredients. Tap an ingredient for what it is, what in your bar matches (for rums, bottles with the same Smuggler&apos;s Cove number count too) and bottles to look for; {b("Back to")} the drink takes you straight back.</>,
      <>When you&apos;re signed in, the card says {b("We can make this")} or what&apos;s missing from your bar, with a button to add the missing bits to the shopping list.</>,
      <>Every recipe credits and links to where it came from (Difford&apos;s Guide, the IBA, or a book).</>,
    ],
  },
  {
    id: "rate",
    icon: "⭐",
    title: "Rating what you try",
    summary: "Keep a log of what you've tasted and what you thought.",
    tips: [
      <>On a recipe card, under {b("Our tasting")}, tap {b("Add rating & notes")}: a score out of 10, the date and a note.</>,
      <>Drinking together? Tick {b("… tried it too")} so it counts for both of you, then each add your own score.</>,
      <>The home page reminds you of drinks you&apos;ve tried but haven&apos;t rated yet.</>,
      <>Your ratings are private: only your household and the friends you&apos;re connected to can see them.</>,
    ],
  },
  {
    id: "next",
    icon: "🧭",
    title: "What to try next",
    summary: "Suggestions based on what you've loved so far.",
    tips: [
      <>{b("Try next")} on the home page shows three picks. {b("What to try next")} shows ten.</>,
      <>Each says why it was picked (&quot;Like Zombie: both use…&quot;), and drinks your bar can already make get a boost.</>,
    ],
    link: { href: "/next", label: "What to try next" },
  },
  {
    id: "bar",
    icon: "🍾",
    title: "Our bar",
    summary: "Tell the app what bottles you have, and it tells you what you can make. Your bar is shared with your household only.",
    tips: [
      <>Tap {b("Add what we have")} (later {b("Edit our bar")}) and tick what&apos;s on your shelf.</>,
      <>No ticking needed: {b("Scan a bottle or receipt")} reads a photo of a bottle (or a shop receipt) and fills in the form for you to check.</>,
      <>Quicker: {b("Scan a barcode")} with your phone&apos;s camera. A bottle anyone here has saved before fills in at once; others are looked up in free product databases. If nobody knows it, snap the label and the barcode is saved with the bottle, so the next scan skips the AI.</>,
      <>Add or fix a bottle&apos;s {b("Barcode")} from its edit page (tap a bottle in our bar), or when you add one by name or photo.</>,
      <>No photo? {b("Type in a bottle")}: tap a match as you type, or let the AI helper fill in the name, style and size.</>,
      <>The page shows what you can make tonight, and {b("Buy next")}: single bottles that would unlock the most new drinks.</>,
      <>Want it to keep count? Set each bottle&apos;s size and how full it is, and it warns you when something is {b("running low")}.</>,
      <>Bought more of something? Tap {b("Bought it")} on the bottle, say how many and what size, then {b("Add to our bar")}. They wait as spares behind the open one.</>,
      <>Juices and mixers add up instead: buy a big carton or a 24-pack of 8 oz cans, and its volume goes on top of what we have. Change the total any time in {b("Bottle levels")}, in ounces or ml.</>,
      <>A different size has its own barcode, so buying one asks for it. Sizes come in ml and in {b("ounces")}, for bitters, juices and mixers. Not listed? Pick {b("Other size…")} and type it.</>,
      <>Tap {b("Edit")} next to any bottle to change what it is, its name, size or how much is left, to remove a spare added by mistake, or to remove it. {b("Clear our bar and start fresh")} empties the whole shelf.</>,
      <>One bottle, two jobs? Pick other styles under {b("Also counts as")} when you add or edit it, and drinks that ask for any of them count as ones you can make.</>,
      <>No style that fits (say, a ginger liqueur)? Tap {b("Not in the list? Make a new style")} when you add or edit a bottle, name it and pick its group. Everyone can use it after that.</>,
    ],
    link: { href: "/cabinet", label: "Open our bar" },
  },
  {
    id: "pick",
    icon: "🎲",
    title: "Pick a drink",
    summary: "What can we make tonight? Drinks from your bar, best first.",
    tips: [
      <>Drinks you have every ingredient for come first, then ones {b("one bottle away")} and {b("two bottles away")}, each saying what you need.</>,
      <>Within each group your favourites lead. Drinks you haven&apos;t rated sit in the middle.</>,
      <>Narrow it to {b("Not tried yet")} or a base spirit (&quot;In the mood for&quot; gin, rum…), or tap {b("Pick one for us")} for a random drink you can make now.</>,
    ],
    link: { href: "/pick", label: "Pick a drink" },
  },
  {
    id: "made",
    icon: "🥂",
    title: "We made this",
    summary: "Made a drink? Tap it so the bar stays up to date.",
    tips: [
      <>{b("We made this")} on a recipe card takes what you poured off the bottles you&apos;re tracking.</>,
      <>Tapped it by mistake? {b("Undo")} puts it all back.</>,
    ],
  },
  {
    id: "shopping",
    icon: "🛒",
    title: "Shopping list",
    summary: "One list for your bar, filled from anywhere in the app.",
    tips: [
      <>Add from a recipe card, an ingredient page, {b("Buy next")} or any bottle in your bar.</>,
      <>Each item shows what it would let you make, and bottles to look for, with store links.</>,
      <>Bought it? {b("Got it")} moves it into your bar.</>,
    ],
    link: { href: "/shopping", label: "Open the shopping list" },
  },
  {
    id: "add-recipe",
    icon: "✨",
    title: "Adding recipes (with the AI helper)",
    summary: "Add drinks from a book, a website or a bar menu.",
    tips: [
      <>{b("Add a recipe")} on the home page. Snap a photo of a book page, paste a link or text, and the helper fills in the form.</>,
      <>Saw something good at a bar? {b("From a menu")}: type the ingredients and it works out likely amounts. Those recipes carry a {b("Best guess")} badge until you&apos;ve made and tweaked them.</>,
      <>Recipe serves two or more? Keep the amounts as written and check {b("This recipe makes")}: the app works out the single drink. Added one at the wrong size? Edit it and pick the right number.</>,
      <>Nothing is saved until you check it and tap save. The helper can get things wrong, so give it a quick look.</>,
    ],
  },
  {
    id: "originals",
    icon: "✦",
    title: "Sharing your own creations",
    summary: "Made up a drink? Share it with everyone in the app, with your name on it.",
    tips: [
      <>On {b("Add a recipe")}, tap {b("Share a drink you made up")}, or tick {b("This is my own creation")} on any recipe you add.</>,
      <>Originals show up for every member (other recipes stay with your bar and friends), marked {b("Original · by")} you. Find them all under {b("Originals")} on the home page.</>,
      <>Others can rate, make and shop for your original; only your household can change it, and only you can delete it.</>,
      <>Copied a recipe from a book, bar or website? Leave the box off: those stay private.</>,
    ],
    link: { href: "/?show=originals", label: "See the originals" },
  },
  {
    id: "tweak",
    icon: "🧪",
    title: "Tweaking a recipe",
    summary: "Too sweet? Too strong? Make it your own without losing the original.",
    tips: [
      <>On a recipe card, {b("Critique this recipe")}: say what was off and the helper suggests small changes, with reasons.</>,
      <>Save it as a trial and make it. Then {b("Keep it")} (it becomes &quot;our version&quot;) or {b("Drop it")}.</>,
      <>The original is always one tap away with {b("See the original")}.</>,
      <>For now only John and Genny can tweak recipes, fix style tags and change collections. Everyone sees the results.</>,
    ],
  },
  {
    id: "rums",
    icon: "🏝️",
    title: "Ingredients & rum numbers",
    summary: "What's in the bottle, and what to buy.",
    tips: [
      <>{b("Browse ingredients")} lists every ingredient with example bottles, links to look them up at the store, and the drinks that use it.</>,
      <>{b("Rum numbers")} sorts rums the way the Smuggler&apos;s Cove book does. In the shop, snap a label (or type the name) and tap {b("What number is it?")}.</>,
    ],
    link: { href: "/ingredients", label: "Browse ingredients" },
  },
  {
    id: "stats",
    icon: "📊",
    title: "Stats",
    summary: "How far through the list you are, favorites, and where tastes differ.",
    tips: [
      <>Find it at {b("See all our stats")} on the home page.</>,
      <>
        Tap someone&apos;s average on the home page (or their name on The family) to see every drink they&apos;ve rated, the
        spirits, styles and ingredients they like best, and a few drinks to make for them from your bar.
      </>,
    ],
    link: { href: "/stats", label: "See the stats" },
  },
  {
    id: "family",
    icon: "🌺",
    title: "The family",
    summary: "Everyone who's joined, grouped by bar.",
    tips: [
      <>Find it at {b("The family")} on the home page. Your own bar and your friends are marked.</>,
      <>It shows names only. Ratings stay private to your bar and your friends.</>,
    ],
    link: { href: "/members", label: "See the family" },
  },
  {
    id: "settings",
    icon: "⚙️",
    title: "Settings",
    summary: "Your account and password. Tap Settings at the top of any page.",
    tips: [
      <>It shows the email you sign in with. Codes are always sent there.</>,
      <>Want a password as well as the emailed code? Type one under {b("Password")} and tap {b("Save password")}.</>,
      <>Want to bring someone in? {b("Invite a friend")} is there too. Once they join, you see each other&apos;s ratings.</>,
      <>
        John or Genny approve each new invite first. Your link shows up in Settings once it&apos;s approved, and we email you when it&apos;s ready to
        send.
      </>,
    ],
    link: { href: "/settings", label: "Open Settings" },
  },
  {
    id: "phone",
    icon: "📱",
    title: "Put it on your phone",
    summary: "It works like an app from your home screen.",
    tips: [
      <>iPhone: open equalparts.online in Safari, tap the Share button, then {b("Add to Home Screen")}.</>,
      <>Android: in Chrome, tap the ⋮ menu, then {b("Add to Home screen")} (or {b("Install app")}).</>,
    ],
  },
];

/** Shown at the end of the guide. */
export const GUIDE_HELP: ReactNode = (
  <>
    Stuck, or found something that looks wrong? Tell John or Genny, or whoever invited you. And if you just want to dive in,{" "}
    <Link href="/" className={a}>
      start with the drinks
    </Link>
    .
  </>
);
