# DESIGN.md — Sharma Family Clinic token app

Design brief for every AI or human session that touches this repo. Read it
before any UI edit. It is short on purpose.

## Product and modes

Zero-dependency queue for small Indian clinics. Three surfaces, three modes:

- **Patient pages** (`/`, `/book`, `/p/<id>`) — Operate. The visitor is often
  anxious, older, on a cheap phone, possibly reading Hindi. Clarity and big
  tap targets outrank expression.
- **Staff pages** (`/desk`, `/doctor`) — Operate. Used all day, one-handed,
  under time pressure. The primary action is always the biggest thing.
- **TV board** (`/tv`) — glanceable from 3 meters. Contrast and size only.

## Type

- Body: system stack only (`-apple-system, SF Pro Text, system-ui, Segoe UI,
  Roboto`). Never Inter, Geist, or Space Grotesk.
- Display/headings: Bricolage Grotesque (self-hosted in style.css).
- Numerals: `ui-rounded`/`ui-monospace` stack with `font-variant-numeric:
  tabular-nums` for anything that counts.
- Hindi: Noto Sans Devanagari stays in every stack.
- `html.big` is the elder mode; never break its scaling.

## Color

- One accent: `--navy` = `#007AFF` (dark mode `#0A84FF`). If a second accent
  seems needed, the answer is hierarchy, not a new hue.
- Status colors only for status: `--ok`, `--warn`, `--bad` with their tints.
  Amber means "needs action now", green means "here / good", red means
  destructive or gone.
- No gradients. No purple. The dot grid and the orb are the only decoration,
  and they are user-requested — keep them intentional, never add more.
- Neutrals are the iOS grouped-list palette already in apple.css.

## Shape and depth

- `--r` (14px): every control, button, input, tile. `--r2` (22px): cards,
  sheets, dialogs. Pills/chips use 999px. Nothing else.
- One shadow: the neutral card shadow in apple.css. No colored glows, no
  drop shadows on text or icons. Focus gets a 4px `--tint` ring.
- No borders on cards in the Apple layer; separation comes from the paper
  background.

## Spacing

4pt base scale: 4, 8, 12, 16, 20, 24, 32, 40. Card padding 18, section gap
12, page padding 16. Fewer cards, more room: group related controls into one
card instead of stacking three.

## Motion

Motion must mean something: entrance (fade-up, `.reveal`), press feedback
(scale .95), number changes (roll), state changes (sheet). Tokens:
`--spring` for entrances, `--spring2` for press. No decorative loops except
the live-status pulse. `prefers-reduced-motion` is honored everywhere.
For new transitions use the transitions.dev free patterns
(`npx transitions-dev add <name>`). Its license (read 2026-12-06) lets a
product ship the transitions it uses; it only forbids republishing the
library as a competing pack. So copy in just the snippets the app uses and
keep each one's transitions.dev comment. Used so far: number pop-in (token
tiles), modal open, error state shake.

## States (never ship without all four)

1. Loading: skeleton rows or the `.dots3` thinking dots, never a bare
   spinner on a blank card.
2. Empty: one line saying what will appear here and how it gets there.
3. Error: plain words, what happened and what to do, with a retry. Hindi +
   English (i18n.js), no codes, no "Oops".
4. Not found: the styled 404 page (server-rendered), link back home.

## Copy

Sentence case. Short. Verbs on buttons ("Call next", not "Submit"). No "it's
not X, it's Y", no checkmark-bullet marketing, no em-dash drama. Everything
user-facing exists in English and Hindi in i18n.js.

## Icons and imagery

Inline stroke SVGs (`.ic`) only. No emoji as UI icons. No stock or AI art;
the app has no photos and does not need any.

## Agent skills

Vendored in `.claude/skills/` (licenses included):

- `impeccable` (Apache-2.0, pbakaus) — design audit/critique/polish.
- `animate`, `review-animations` (MIT, Emil Kowalski) — motion decisions
  and review.

Use them: run an audit pass before calling any UI work done, and run the
screenshot harness (`node scripts/shot.mjs`) and look at every page at
390px before committing.
