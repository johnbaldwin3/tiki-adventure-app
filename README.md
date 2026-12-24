# Equal Parts

John (JB) and Genny (GM)'s home bar app: a mobile-first tasting log, bar
inventory, shopping list and recipe book, organised into **collections**
(Tiki, Classics, Prohibition, and any we add). It started as "Adventures in
Tiki", a tracker for Difford's Guide's Top 100 Tiki & Tropical Cocktails;
that's now the Tiki collection, which keeps its name and tropical look.

**Live:** https://equalparts.online (the old https://tiki-adventure-app-beige.vercel.app still works)

Recipe data (ingredients, amounts, glassware, garnish) is independently
verified against each cocktail's actual recipe page on
[diffordsguide.com](https://www.diffordsguide.com/cocktails/directory/styles/tiki-tropical) —
see `seed-data/cocktails.json`. The Classics are the International
Bartenders Association's [official cocktails](https://iba-world.com/cocktails/all-cocktails/),
checked the same way against each drink's IBA page -- see
`seed-data/iba-cocktails.json`. Method descriptions are written in our own
words rather than copied from the source, and every recipe card credits and
links back to the original.

## Stack

- [Next.js](https://nextjs.org/) (App Router, TypeScript)
- [Tailwind CSS](https://tailwindcss.com/) for mobile-first styling
- [Supabase](https://supabase.com/) (Postgres + Auth) for the database
- [Vitest](https://vitest.dev/) for unit tests
- [Playwright](https://playwright.dev/) for end-to-end tests
- Deployed on [Vercel](https://vercel.com/) (Hobby plan)

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in your Supabase project URL + anon key
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The app reads the cocktail list and tastings live from Supabase
(`src/lib/supabase.ts`, `src/lib/cocktails.ts`) using the publishable/anon
key, which only has public SELECT access. Saving a rating requires signing
in; see below.

## What's in the app

- **Collections** -- a row of collection pills on the home page (`?c=tiki`,
  `?c=classics`, `?c=prohibition`, or All drinks) scopes the list, search,
  filters, "Try next" and the progress tiles. Tiki shows the original
  "Adventures in Tiki" header; everything else the calmer Equal Parts look.
  Starting collections (migrations 0011/0012, from `seed-data/collections.json`):
  - **Tiki** -- Difford's Top 100 Tiki & Tropical, our own recipes at the
    time, plus IBA Tiki, Piña Colada and Planters Punch.
  - **Classics** -- all 102 IBA official cocktails: 96 new rows
    (`source = 'iba'`, read-only, ingredients as IBA publishes them in ml)
    plus the six already in Difford's list (Mai Tai (Trader Vic's), Zombie,
    Jungle Bird, Missionary's Downfall, Three Dots and a Dash, Suffering
    Bastard), which keep Difford's recipe with a note that IBA's differs.
  - **Prohibition** -- 18 drinks created or first recorded during US
    Prohibition (1920–1933), plus the Daiquiri (popularised then), each
    with a dated story and a source link on its card. Bloody Mary and Mimosa
    are left out: neither is documented until after repeal.
  A recipe card lists its collections (tasters can change them there);
  `/collections` lets tasters add, rename and remove collections (the three
  starting ones can be renamed, not removed); the recipe form has
  collection checkboxes (pre-ticked when "Add a recipe" is used from a
  collection). Stats show progress per collection. Logic in
  `src/lib/collections.ts`.
- **Style tags** -- every drink gets one build (Sour, Spirit-forward,
  Highball, Juice-led, Creamy & rich, Sparkling, Aperitif), its base
  spirits (or Lower-alcohol / Liqueur-led) and flavor words (Bitter, Smoky,
  Herbal, Spiced, Fruity, Nutty, Coffee & chocolate). They're worked out
  from each recipe's verified ingredients and amounts by the rules in
  `src/lib/styles.ts` (shown on the home page under "How tags are worked
  out"; dashes and rinses don't count as a flavor), never guessed. Filter the
  list with `?style=spirit-forward,gin` (all of them); tap a tag on a recipe
  card for every drink with it. Tasters can fix a drink's tags on its card;
  only the differences are stored (`cocktail_style_overrides`, migration
  0013), so rule improvements still reach everything else.
- **Critique a recipe & "our version"** -- on a recipe card (tasters only),
  "Critique this recipe": tick what was off (too sweet, too strong / boozy,
  too bitter, flat…) and/or add a note; the recipe helper (OpenRouter,
  `src/lib/server/critique-ai.ts`) suggests small changes with reasons,
  shown as a before/after. Nothing is saved until "Save as a trial"
  (amounts, wording and method can be edited first). Make the trial, then
  **Keep it** (it becomes "our version": shown by default and used by our
  bar, the shopping list, style tags and pours) or **Drop it**. The verified
  Difford's / IBA / our-own recipe is never overwritten: "See the original"
  (`?version=original`) is one tap away, and "Go back to the original"
  sets our version aside. Stored in `cocktail_versions` (migration 0014):
  one trial and one kept version per drink, changed only through
  `save_cocktail_trial` / `keep_cocktail_version` / `retire_cocktail_version`,
  forward-only (a trigger), and a page that's out of date can't replace the
  other taster's newer trial.
- **Rum numbers (`/rums`)** -- the Smuggler's Cove rum classification
  (Martin & Rebecca Cate, 2016, pp. 197-199, transcribed from John's copy in
  `src/data/smugglers-cove.ts`): 21 categories by raw material, still and
  age, 8 of them numbered for the book's recipes. Look a bottle up in the
  book's list (`?q=`), or -- tasters -- **check a bottle in the shop** from a
  label photo or its name: names the book lists are answered from the book
  (no AI); anything else goes to the rum checker (OpenRouter, schema
  `rum_number`), shown as a best guess using the book's rules -- and if it
  reads a bottle the book does list, the book wins. Save the answer onto a
  rum in our bar (`cabinet_items.rum_category` + where it came from,
  migration 0015). Numbers also show on our bar's shelf, recipe-card rum
  lines and rum ingredient pages; "≈" marks our closest match rather than
  the book's listing.
- **Home (`/`)** -- progress tiles and every drink, filterable by
  All / Tasted / Not yet and by ingredient (pick one or more; drinks using
  all of them, or any of them). Every filter state is a shareable URL, e.g.
  `/?show=untasted&ing=aged-jamaican-rum,falernum&match=any`. A search box
  (`?q=`) matches names, spirits and ingredients: every word must start a
  word somewhere, ignoring case, accents and punctuation ("pina", "jamaican
  falernum", "trader vics"). "Try next" shows three suggestions. Tap a drink
  for its recipe card.
- **What to try next (`/next`)** -- ten drinks we haven't tried, ranked by
  how much they share ingredients with drinks we rated above our average
  (and below it, downwards), plus a boost for what our bar can make when
  signed in; each says why ("Like Zombie (our 8.9): both use …"). Pure
  logic in `src/lib/suggest.ts`.
- **Recipe card (`/cocktails/[slug]`)** -- ingredients (make 1×–8×, and
  show amounts as written, in fl oz or in ml: `?serves=2&units=ml`; the unit
  choice is remembered; converted at 1 fl oz = 30 ml, Difford's own basis,
  so ml shows Difford's original amounts exactly; dashes/drops round to
  whole numbers; barspoons of powder are never converted -- see
  `src/lib/amounts.ts`), glass, garnish,
  method, "Our tasting" (ratings, dates, notes), and a credit link to the
  original on Difford's Guide.
- **Stats (`/stats`)** -- progress by Difford's rank band, John vs Genny,
  rating spread, where we disagree, favorites.
- **Ingredients (`/ingredients`)** -- every ingredient in our recipes as a
  brand-neutral style, grouped by family, with example bottles to look for
  and the drinks that use it. Recipe-card ingredient lines link here. The
  catalog lives in `src/data/ingredients.ts`: each style has a family,
  example brands (for rum, taken from Difford's Guide's product listing for
  the exact style, linked on the page), and "staple" flags for what's
  assumed always on hand (fresh citrus, water/soda/salt).
  `INGREDIENT_ALIASES` maps each recipe's exact wording to a style without
  changing the verified recipe text; unit tests fail if any recipe line is
  unmapped. Each example bottle links to a Total Wine search (their site
  shows stock at your chosen store), and the page offers a tap-to-call link
  for WineXpress (Five Forks), which has no online catalog
  (`src/lib/stores.ts`).
- **Our bar (`/cabinet`)** -- JB & GM's shared home bar (signed-in tasters
  only). Tick what's on the shelf at `/cabinet/edit` (optionally the exact
  bottle); the page lists what we can make right now, and "Buy next" --
  single ingredients that would each complete more drinks. Recipe cards
  say "We can make this" or what's missing, and ingredient pages show an
  "In our bar" chip. Staples and lines marked "(optional)" never count as
  missing. Saves only the rows you changed, so two people editing at once
  don't undo each other (`planCabinetSave` in `src/lib/cabinet.ts`). Stored
  in `cabinet_items` (migration 0006; RLS: tasters only, `updated_by` must
  be you).
- **Living bar inventory** -- on `/cabinet/levels` set each bottle's size
  and roughly how full it is. "We made this" on a recipe card (for the
  chosen servings) records the pour and counts tracked bottles down;
  "Undo" puts back exactly what was taken. Only liquid volume lines count
  (not dashes/drops, barspoons, optional lines or staples). Bottles below
  about a fifth (at least ~60 ml) show as **running low** on our bar and the
  home page, can go on the shopping list as a restock, and "Got it" refills
  them. The bookkeeping is in the database (`record_pour`/`undo_pour`,
  migration 0009): validated, locked in a fixed order, and idempotent per
  submit so a double tap counts once.
- **Bar scanner (`/cabinet/scan`)** -- snap **a bottle**: an AI model
  (the same OpenRouter setup as the recipe helper) reads the product, its
  style from our catalog, the size on the label and estimates how full it
  is; or snap **a receipt** (grocery store, WineXpress, a liquor store) to
  list what was bought. Either way you check a form first (it says what a
  save would replace in our bar, flags odd sizes, and adds receipt bottles
  as full); then it goes into our bar with sizes and levels.
- **Shopping list (`/shopping`)** -- one shared list (signed-in tasters
  only). Add from a recipe card ("Add all 3 to shopping list"), an
  ingredient page, "Buy next" in our bar, or the ideas on the list itself.
  Each item shows what it would complete together with the rest of the
  list, bottles to look for with Total Wine search links, and WineXpress's
  number. "Got it" moves it into our bar (keeping any bottle already noted);
  ticking it in our bar also takes it off the list. Stored in
  `shopping_items` (migration 0007; RLS: tasters only, `added_by` must be
  you). Pure logic in `src/lib/shopping.ts`.
- **Our own recipes (`/cocktails/new`, tasters only)** -- add drinks beyond
  the Top 100; they're mixed into the list (after the 100, marked ★ "Our
  recipe"), searchable, rateable, and understood by our bar, the shopping
  list and the ingredient filter. The **recipe helper** reads a photo of a
  book page or card, a web link, or pasted text with an AI model via
  OpenRouter (`TIKI_OPEN_ROUTER_API_KEY`, server-only; model
  `google/gemini-3.8-flash`, override with `TIKI_OPENROUTER_MODEL`), and
  fills in a form you check and fix before saving -- nothing is saved
  without review. It keeps the source's amounts, paraphrases the method,
  suggests a catalog style per ingredient, and lists what it wasn't sure
  of. Links are fetched server-side with SSRF protection
  (`src/lib/server/net-guard.ts`: public addresses only, checked at
  connect time; ports 80/443; ≤3 redirects; 2 MB; one 50 s deadline).
  Either taster can edit one of our recipes; only the taster who added it
  can delete it (which also removes both tasters' ratings for it). The
  verified Top 100 and IBA drinks stay read-only (migration 0008: RLS + column grants).
  **Member originals** (`cocktails.is_original`, migration 0025): a drink
  someone made up themselves can be shared with every member, credited by
  name (from `member_directory()`), and found under the **Originals** list
  filter (`?show=originals`). Only the creator's household can edit an
  original or change the mark; other members can read, rate and shop for it.
- **Recipe from a menu (`/cocktails/new` → "From a menu")** -- type what a
  bar menu says (ingredients, no amounts), optionally the drink name, the
  bar, and/or a photo of the menu. The recipe helper works out plausible
  amounts from the ratios in our own tested recipes (sent as a compact
  library; other guesses are left out) and classic drink structures, with
  an optional web search (OpenRouter's web plugin, a few cents). The review
  shows how it got there: its reasoning, links to the recipes of ours it
  leaned on (names checked against our list), and the web pages it read
  (from the API's citations only; never saved as the recipe's link). Saved
  guesses carry a **Best guess** badge on the card and in the list
  (`cocktails.is_guess`, migration 0010: only our recipes can be guesses);
  untick it in the editor once you've tasted and adjusted it.
- **How it works (`/guide`)** -- a short, friendly guide to every feature
  for people who didn't help build the app, linked as **Help** in the top
  bar on every page. Signed-in people also get a "New here?" card on the
  home page until they tap **Hide this** (remembered per browser in the
  `ep_welcome` cookie; the guide's last section brings it back). The
  content is one array in `src/app/guide/sections.tsx`: add an entry (or a
  tip) when a feature ships.
- **Sign-in & editing** -- see below.

### Signing in & saving ratings

JB and GM sign in with a **6-digit code emailed to them** (the default on
`/login`: `signInWithOtp` with `shouldCreateUser: false`, then `verifyOtp`
in the same tab, so it works when the email opens in a mail app's own
browser) or with email + password (`/login?with=password`), and can then add
or edit **their own** rating, date and notes from any recipe card
(`/cocktails/[slug]/tasting/[initials]`, anyone in your household). You stay signed in until you sign
out: the session cookie lasts 400 days and `src/proxy.ts` refreshes the
token on each visit (`src/lib/auth/cookies.ts`). Signing out only signs
out that browser.

Who may sign up, and who may edit what, is enforced in the database
(`supabase/migrations/0003_taster_auth.sql`): only emails listed in
`taster_accounts` can create an account. Every taster belongs to a
**household** (a bar; migration 0017): the cabinet, shopping list and pours
belong to the household, and RLS lets you see and change only your own
household's, and add or edit tastings only for people in your household.
JB and GM are one household and the app's admins (`tasters.is_admin`);
collections, style tag fixes and "our version" trials are admin-only for
now. A new taster needs a household (`tasters.household_id`).

**Ratings are private** (migration 0018): you see the tasters, tastings and
home-made ("ours") recipes of your household and of the households of
anyone connected to someone in it (`connections`, one row per friend pair;
`visible_taster_ids()`). **Signed out you see only a landing page**: the
recipes are copyrighted, so the catalog, collections and tags are
members-only too (no anon reads at all), and `src/proxy.ts` sends any other
page to sign in and back (`src/lib/auth/public-paths.ts`). So page reads go through the viewer's session
(`src/lib/read-client.ts`), not the anon client. The list, averages, ranks
and stats use your household's first two members as the a/b columns
(`householdSlots` in `src/lib/people.ts`); friends' ratings show on the
recipe card under "Friends", read-only.

**Joining by invite** (migration 0019): a member makes a link in Settings
(`create_invite()`; at most `max_open_invites` unused links each, and no
new links once `max_members` tasters exist or `invites_enabled` is off, all
in the one-row `app_settings` table). `/join/<token>` works signed out:
`invite_preview()` says who sent it or why it doesn't work, and
`claim_invite()` creates the new taster, their household of one, their
`taster_accounts` row and a connection to the inviter. The app then emails a
code (`signInWithOtp` with `shouldCreateUser: true`, which the 0003 trigger
now allows), so the account only exists once they prove the email is
theirs. Until their first sign-in the same link can correct a mistyped email;
after that it's spent. The "Confirm signup" email template must include
`{{ .Token }}`, since a brand-new account's first code is sent with that template.

**Invite approvals** (migration 0020): an admin's link works straight
away; anyone else's waits (`invites.approved_at` is null) and shows no
link until John or Genny approve it under "Invites to approve" at the top
of Settings (`pending_invites()`, `approve_invite()`, `decline_invite()`).
Admins see a count badge on Settings in the top bar while anything waits.
A waiting link answers `pending` in `invite_preview()` / `claim_invite()`.
Approving restarts its 14 days. The app emails the admins once per waiting
link (`admin_alert_emails()`) and emails the inviter when it's approved,
through Resend's API (`src/lib/server/email.ts`): set `RESEND_API_KEY` in
Vercel for Production and Preview (optional `RESEND_FROM`, default
`Equal Parts <invites@equalparts.online>`). Without the key the emails are
skipped and logged, and the badge still works.

Emails are kept out of git; add one with:

```sql
insert into public.taster_accounts (taster_id, email)
select id, 'someone@example.com' from public.tasters where initials = 'GM';
```

One-time Supabase setup (Dashboard → Authentication):

- **URL Configuration:** set **Site URL** to the live site and add
  `https://<live-site>/**` and `http://localhost:3000/**` to **Redirect
  URLs** (no `*.vercel.app` wildcards), so confirmation and reset emails
  link back to the app.
- **Sign In / Providers → Email:** keep **Confirm email** ON (it proves the
  person owns the address) and set **minimum password length** to 8 to
  match the app.
- Once JB and GM have both created accounts, turn **Allow new users to
  sign up** OFF. The allow-list trigger stays as a backstop.
- **Emails → Templates → Magic link:** must show the code, `{{ .Token }}`
  (the default template only has a link). Code sign-in sends this template.
  Send it through your own SMTP (e.g. Resend); Supabase's built-in email is
  heavily rate-limited.
- Leave session time-box / inactivity timeout off (so sign-ins persist).
- Recommended: turn on **Secure password change** (Sign In / Providers →
  Email). The app only offers the change-password form right after a reset
  email link, but that's a convenience guard; this setting is what actually
  stops a stolen session from changing the password.
- Leaked-password protection is Pro-plan only, so it's off on this project.

## Database setup (fresh project) & backups

Everything needed to rebuild the database is in the repo:

1. Apply `supabase/migrations/0001` … `0015` in order (Supabase SQL editor
   or `supabase db push`). 0012 (the IBA drinks and collections) is
   generated from `seed-data/iba-cocktails.json` and
   `seed-data/collections.json` by `node scripts/generate-collections-sql.mjs`
   (a unit test checks it's up to date). Note: 0012's Tiki step files every
   Difford's row -- so on a fresh project, run the migrations up to 0011,
   then `supabase/seed.sql`, then 0012.
2. Run `supabase/seed.sql` -- the two tasters, the 100 verified cocktails
   (with slugs) and the launch tasting log. It's generated from
   `seed-data/cocktails.json` by `npm run db:seed-sql`.
3. Add the taster emails to `taster_accounts` (SQL above).

Ratings entered in the app since launch live only in Supabase. To back them
up, export the `tastings` table as CSV (Dashboard → Table Editor → tastings
→ Export), or `pg_dump` with the connection string from Dashboard → Connect.

## Testing

```bash
npm test            # unit tests (Vitest)
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm run test:e2e    # end-to-end tests (Playwright; run `npx playwright install chromium` first)
```

e2e needs ports 3100 (app) and 54329 (mock database) free. To use an
already-installed Chromium instead of downloading one, set
`PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome`. The suite covers every page on
desktop and a Pixel 7 viewport, sign-in flows, editing, an axe WCAG 2.1 AA
scan of every page (`e2e/a11y.spec.ts`), and "database down" error states
(`e2e/db-down.spec.ts`, which runs last because it flips the shared mock).

The e2e suite never touches the real database: `playwright.config.ts` starts
`e2e/mock-supabase.mjs` (a tiny PostgREST stand-in serving fixtures from
`seed-data/cocktails.json`) and builds the app into a separate `.next-e2e`
dir pointed at it. Running e2e rewrites the gitignored `next-env.d.ts` to
reference `.next-e2e`; the next `npm run dev`/`build` puts it back.

### Colors & contrast

The app uses one deliberate light tropical theme (it doesn't switch to dark
mode). Every text/background pairing in `src/app/globals.css` meets WCAG AA
(4.5:1 for normal text, 3:1 for large text and field outlines), and the
chart colors were checked for colorblind separation -- see the comments in
that file. After changing colors, re-run the e2e suite: the axe scan fails
on any contrast regression.

### App icons

The logo is a carved tiki head under palm fronds on a teal-to-coral sunset
(the grin's two rows of teeth make an equals sign). `src/app/icon.svg` is
the master: modern browsers use it as the tab icon, and
`src/components/logo.tsx` draws the same artwork in the header. The PNG/ICO
versions are exported from it: `src/app/favicon.ico` (16/32/48),
`src/app/apple-icon.png` (180, square corners for iOS) and
`public/icons/` (192 and 512 for Android / Add to Home Screen, plus a
maskable 512), listed in `src/app/manifest.ts`. After changing the SVG,
update `logo.tsx` to match and run `node scripts/export-icons.mjs`.

## Project status

Built in small phases, each unit + e2e tested and reviewed by a dedicated
review pass:

1. ✅ Ingredient audit — verified all 100 cocktails against Difford's Guide
2. ✅ Project scaffolding — Next.js app, tests, repo, first deploy
3. ✅ Database schema & seeding (Supabase)
4. ✅ Core read-only UI — full Top 100 list with All / Tasted / Not yet filter, full-screen recipe cards with "Our tasting" notes
5. ✅ Interactive tasting features — per-taster edit form for rating, date, notes and tried
6. ✅ KPI dashboard & polish — /stats page (progress by Difford's band, John vs Genny, rating spread, where we disagree, favorites), site-wide 404 and error pages
7. ✅ Authentication for registered users — email + password sign-in for JB & GM (allow-listed), edit only your own tastings (RLS), stay signed in until you sign out
8. ✅ Final QA & handoff — axe accessibility scan of every page, "database down" tests, rebuild-from-repo seed script (verified on a fresh Postgres), docs

### Beyond the original plan

9. ✅ Ingredient catalog — tidy styles & families for all 153 recipe wordings, researched example bottles, ingredient browser and pages, Total Wine / WineXpress links
10. ✅ Filter by ingredient — pick ingredients on the home list (all-of / any-of), combined with Tasted / Not yet
11. ✅ Bar cabinet — "Our bar": what we have, what we can make now, what to buy next; markers on recipe cards and ingredient pages
12. ✅ Shopping list — shared list from recipe cards, ingredient pages and our bar; what each item completes, where to buy, "Got it" into our bar
13. ✅ Search & "What to try next" — search box on the list, explainable suggestions on the home page and /next
14. ✅ Our own recipes + AI recipe helper — add from a photo, link or text (reviewed before saving), mixed into the list; edit/delete
15. ✅ Servings & units — 1×–8× and as written / fl oz / ml on every recipe card
16. ✅ Living bar inventory — bottle levels, "We made this" pours (with undo), running-low alerts and restocking
17. ✅ Bar scanner — add bottles from a photo (style, size, estimated level) or from a receipt
18. ✅ Recipe from a menu — a best-guess recipe from a menu listing, using our recipes' ratios (+ optional web search), badged until tested
19. ✅ Equal Parts: collections — renamed from Adventures in Tiki; Tiki, Classics (the 102 IBA official cocktails) and Prohibition collections, add/rename your own, per-collection stats; 44 new catalog styles for the classics (vermouths, whiskeys, liqueurs…)
20. ✅ Style tags — build, base spirit and flavor tags from the recipes (rules shown in the app), filter by style, fix any drink's tags
21. ✅ Critique a recipe — AI-suggested tweaks from "too sweet / too strong…", tried as a trial, kept as "our version" (original one tap away)
22. ✅ Rum numbers — Smuggler's Cove categories from the book, bottle lookup, photo rum checker at the store, numbers on our bar / recipes / ingredients
23. ✅ Back to the list & broad spirit picks — a recipe card's back link (and the browser's back button) returns to the list with its filters, scroll position and the drink you opened; "Any rum", "Any gin"… in the ingredient filter
24. ✅ We tried it — either taster can enter or edit the other's rating (the card says who entered it), "Genny tried it too" marks both as tried, and the home page asks each of us for the ratings we still owe (migration 0016)
25. ✅ Sign in with a code — "Email me a sign-in code" is the default on /login (password still available); first step toward the friends & family version
26. ✅ Households — the bar (cabinet, shopping list, pours) belongs to a household; JB & GM are one household and the admins; tighter database rules ready for more people (migration 0017)
27. ✅ Friends & private ratings — connections between tasters; ratings, tasters and home-made recipes visible only to your household and friends; signed out, only a landing page (recipes are members-only); the list, stats and card follow the signed-in household instead of fixed JB/GM columns (migration 0018)
28. ✅ Type in a bottle -- add a bottle to our bar by name (no photo), with its style guessed from the catalog's example brands
29. ✅ Invites — members make personal, single-use invite links in Settings (copy, share, "Email it" with a prefilled message in their own mail app, or "Copy email" to paste into any email service; 14-day expiry, cancel any time); a new person joins with their name and email and an emailed code, gets their own household and is connected to whoever invited them, then sees a welcome screen. Settings also lets anyone set a password. Collections, style fixes, our versions and the AI critique are for admins only. Kill switch and caps in `app_settings` (migration 0019)
30. ✅ How it works — a quick guide to every feature (`/guide`), Help link in the top bar, and a hideable "New here?" card on the home page
31. ✅ Invite approvals — members' invite links wait for an admin's OK (Approve / Decline in Settings, a count badge on Settings for admins, an email to the admins and to the inviter once approved, via Resend); admins' own links work straight away (migration 0020)
32. ✅ Order this drink — a button on every recipe that sends another member a link to it (share sheet on phones, Text, Email, Copy link); the link is members-only, so whoever opens it signs in and lands right on the recipe
33. ✅ The family — every member can see everyone in the app, grouped by bar, with their own bar and friends marked (`/members`, linked from home); names only, ratings stay private (migration 0021)
34. ✅ Edit one bottle and start fresh — an Edit link on every shelf bottle opens its page (what it is, which bottle, size, a typed "% left", or remove it), and "Clear our bar" (with an are-you-sure step) empties the household's shelf; no database change
35. ✅ Leave out an ingredient — a "Leave out" picker in the ingredient filter hides drinks that need it ("we're out of lime"), incl. broad picks like "Any gin"; optional lines don't count (`?not=`)
36. ✅ Recipe at a glance + A–Z — each list row shows "N ingredients" (in words, so it never reads as a score) and the ingredients in pour order; a Sort: Ranked / A–Z switch, with letter sections and a jump bar (`?sort=az`)
37. ✅ Quicker bottle adds — scan a bottle's barcode with the phone camera (ZXing, works in iPhone Safari) or type its number; looked up in our own saved barcodes first, then Open Food Facts and UPCitemdb (free, no keys), and remembered once saved so the next scan is instant (migration 0022); typing a bottle name suggests saved bottles and catalog brands, and "Fill in the rest with AI" fills name, style and usual size
38. ✅ Barcodes that stick — a scan nobody knows offers "snap the label" (the AI reads the photo) or typing its name, and saves the barcode with that bottle; any bottle's barcode can be added, changed or cleared on its edit page (scan or type), and adding a bottle by name or photo takes an optional barcode. Saved barcodes are shared, so later scans skip the AI (migration 0023 lets members remove a wrong one)
39. ✅ Pick a drink — `/pick` lists what our bar can make now, then drinks one and two bottles away (each saying what's missing, with an add-to-shopping-list button), favourites first (untried drinks count as our average); filter by not tried / tried and base spirit, and "Pick one for us" picks a random ready drink; no database change
40. ✅ Spare bottles — each bottle in our bar can have sealed spares behind the open one (migration 0024 adds `cabinet_items.spares`). Scanning, typing or buying something we already have asks "add as a spare, or replace?"; a receipt line ×2 counts both. When the open bottle runs low our bar and home page say a spare is ready (and it stays off the shopping list), and "Open the next bottle" (on our bar, bottle levels and the bottle page) makes a spare the open one at full, next spare in line after it
41. ✅ New bottle styles — when nothing in the list fits a bottle (e.g. a ginger liqueur), "Not in the list? Make a new style" on the add-a-bottle form and the bottle edit page names a new style and its group; it's shared with every member, reused if the name already exists (case-insensitive), and its page says it's ours. Changing a bottle's style was already on its edit page ("What it is"). Migration 0026 (custom_styles)
42. ✅ Member originals — "Share a drink you made up" on Add a recipe (or tick "This is my own creation" on any recipe): an original is shared with every member (other recipes stay with your household and friends), credited "Original · by <name>" on the card and list, and listed under a new **Originals** filter (`?show=originals`); only the creator's household can edit it or change the mark, only the creator can delete it (migration 0025)
43. ✅ Making it counts as trying it — "We made this" also marks the drink as tried for everyone in our household who hadn't tried it yet (rating, notes and any earlier date kept), and if you haven't rated it, the card says "Needs your rating" with a Rate it link. Undo takes the "tried" back unless someone has rated it or added notes since. No DB change
44. ✅ Taster pages — tap anyone's average on the home page (or their name on The family, or their tile on the stats page) for `/tasters/<initials>`: their average, count and favorite, "Make something for <name>" (three of their favorites and three unrated drinks they'd probably like, from your bar and at most a bottle short, guessed from the styles and ingredients they rate above their own average), their base spirits, styles and ingredients ranked by average (each needs 2+ rated drinks; staples left out), and every drink they've rated, linked to the recipe. Opened from a collection, it keeps that scope (`?c=`). Only household and friends (whose ratings you can already see). No DB change
45. ✅ Ingredient pages: what's in our bar and back to the recipe — an "In our bar" card lists the bottle we have for that exact style plus, for rums, any other bar rum with the same Smuggler's Cove number (book listing, our label, or its style's closest match), or says nothing matches yet. Opened from a recipe card (`?from=<slug>&serves=N`), the page shows "← Back to <drink>" keeping the batch size. No DB change
46. ✅ Clearer AI errors — when an AI helper (recipe import, menu guess, bottle scan, rum check, critique) fails, the message says what happened and what to try (out of credits or key refused: tell John; busy or down: wait; photo unreadable, too big or cut off: a closer photo or paste the text; copyright or safety stop: type it in). A cut-off or garbled answer is retried once with more room, and recipe imports get 8000 tokens (Gemini's thinking counts too). No DB change
47. ✅ Bought it — every bottle in our bar (shelf and running low), its ingredient page and its edit page have "Add to shopping list" and "Bought it" side by side. "Bought it" asks how many (1 to 12) and needs "Add to our bar" to confirm; the bottles go in as spares (or the first becomes the open one if ours was finished) and it comes off the shopping list. Bottles we already have now stay on the shopping list when added on purpose, not only when low. No DB change
48. ✅ Bottle sizes that add up — "Bought it" also asks what size (ours, unless changed). Each spare keeps its own size and opens at it (migration 0027 adds `cabinet_items.spare_sizes`). Each size has its own barcode: buying a new size asks for one, a barcode already saved for another bottle or size is refused, and changing a bottle's size no longer relabels its old barcode. Sizes can be picked in ounces (6 to 128 oz) everywhere, those bottles read in ounces first, and scans and barcode lookups understand "46 fl oz"; still stored in ml. On the shopping list, something we already have uses "Bought it" too. The bottle's edit page lists its spares by size, each with "Remove one" for one added by mistake
49. ✅ Mixers by total volume — juices, sodas, cream of coconut, milk and cream (`isMixer`) are one running total instead of an open bottle with spares. "Bought it" (1 to 48 cans, cartons or bottles, any size), "Type in a bottle", scans, receipts and the shopping list all add ounces or ml to it; "We made this" pours from it, and it runs low at 8 oz (half a container for small cans). The total can be typed in oz or ml on Bottle levels and the edit page. Migration 0028 adds `cabinet_items.pack_ml` (size last bought), folds existing mixer spares into the total and lifts the 5 L limit; a mixer's `size_ml` is null. Every size picker also gets 4 and 5 oz and an "Other size…" to type any size, and bitters start at 4 oz
50. ✅ Bottles that count as more than one style — "Also counts as" on the add-a-bottle form and the bottle edit page: an aged rum can also be our light gold rum. Every "can we make it?" check (our bar, recipe cards, Pick a drink, What next, shopping list, taster pages) uses both, the recipe card says which bottle stands in, and "We made this" counts that bottle down (a style's own bottle comes first if we have one). Migration 0029 adds `cabinet_items.also_styles`
51. ✅ Angostura is a tracked bottle — no longer a staple we always have, so it can be added, sized (4 oz), run low and go on the shopping list like other bitters. Drinks that need it are ready only when it's in our bar; lines marked optional still don't count. No DB change
52. ✅ Recipes that serve more than one — the recipe helper reads how many drinks a recipe makes ("Serves 2", or a page's `recipeYield`) and keeps its amounts as written. "This recipe makes … drinks" on the add and edit forms is saved as the exact 1× (`perDrink` in `src/lib/amounts.ts`), and the card opens at N× so it matches the source. A recipe saved at the wrong size is fixed by editing it and picking the number. No DB change

## Future ideas (not yet scheduled)

Captured from John so they don't get lost, in the order he picked (Sep 2026):

1. ~~Style tags~~ (done, phase 20).
2. Suggestions from our ratings -- "what next" leans toward the styles each
   of us rates highly, and says why; a "surprise me" stretch pick.
3. Broader bar -- open-bottle freshness (vermouth), homemade syrups with a
   made-on date, substitutions ("out of Campari? use Aperol").
4. Hosting extras -- batching for a pitcher or punch bowl (with dilution),
   party prep lists, cost per drink.
- Next up (John, Nov 2026): ~~"we tried" / entering the other taster's rating~~ (done, phase 24);
  ~~broad spirit filters (e.g. all rums)~~ and ~~keep the list's scroll
  position after viewing a card~~ (done, phase 23).
- Smaller ideas: Add to Home Screen (PWA), photos on tastings, progress
  over time
