# Cadencia design system

The single source of truth for how Cadencia looks. Values live in
[`src/app/globals.css`](src/app/globals.css); this file explains them. To see
everything drawn with the real components, run the app and open `#/design`.

## The idea

Cadencia teaches Spanish through salsa, so its look comes from two things salsa
already has:

- **The clave.** Five hits spread over sixteen pulses hold the music together.
  Drawn on a circle and joined up, they make a lopsided pentagon. That shape is
  our logo, our lesson artwork and our player.
- **The record sleeve.** Flat, loud colour with fat lettering. Each lesson has
  a sleeve, and playing a lesson floods the whole screen with it.

The result should feel like a record shop in Havana: hot, confident and
simple. No gradients, shadows, textures or stock illustration.

## Logo

A letter C whose five beads sit on the five hits of the 3-2 son clave. The
circle is turned so the widest rest opens the C.

| Need | File |
| --- | --- |
| Mark, any size | `brand/logo/mark-{ink,paper,tomato}.svg` and `.png` |
| Mark with name (outlined, needs no font) | `brand/logo/wordmark-{ink,paper,tomato}.svg` and `.png` |
| App icons and iOS splash | `public/icons/`, `ios/App/App/Assets.xcassets/` |

- Use ink on light sleeves, and paper on tomato and ink.
- Leave at least one bead's width clear on every side.
- Do not rotate it, outline it or give the beads different colours. The
  positions of the beads are the rhythm.

`npm run brand` rebuilds every file above from `brand/build.mjs`.

## Colour: sleeves

A sleeve is a complete colour world. Put `data-sleeve="mango"` on an element
and everything inside it recolours, because each sleeve defines the same roles.
Components use roles (`bg-background`, `text-foreground`, `bg-primary`), never a
named colour.

| Sleeve | Background | Text | Shape | Hits | Used for |
| --- | --- | --- | --- | --- | --- |
| guava | `#ffd3cb` | `#0e2f26` | `#d62b17` | `#0e2f26` | The page ground |
| tomato | `#d62b17` | `#fff6f2` | `#ffb627` | `#ffd3cb` | Lessons 1, 5, 9… |
| mango | `#ffb627` | `#0e2f26` | `#d62b17` | `#0e2f26` | Lessons 2, 6, 10… |
| lagoon | `#35bfb0` | `#0e2f26` | `#ffd3cb` | `#0e2f26` | Lessons 3, 7, 11… |
| cane | `#a9d055` | `#0e2f26` | `#fff6f2` | `#d62b17` | Lessons 4, 8, 12… |
| paper | `#fff6f2` | `#0e2f26` | `#d62b17` | `#0e2f26` | Cards on any sleeve |
| ink | `#0e2f26` | `#fff6f2` | `#ffb627` | `#ffd3cb` | Marked and inverted states |

Rules:

- The primary action is always ink. On the ink sleeve it is mango.
- One lesson sleeve per screen, plus its paper and ink surfaces. The exception
  is the track list, where the covers sit side by side.
- `src/app/globals.test.ts` fails if any text role drops below 4.5:1.
- There is no dark theme. The sleeves are the theme.

## Type

Both families are open source (SIL OFL 1.1, free for commercial use, images and
video) and bundled with the app. Desktop files are in `brand/fonts/`.

| Role | Utility | Face | Size |
| --- | --- | --- | --- |
| Poster | `font-display text-poster` | Shrikhand | 44 to 76px, fluid |
| Display | `font-display text-display` | Shrikhand | 34 to 48px, fluid |
| Title | `font-display text-title` | Shrikhand | 24px |
| Heading | `text-heading` | Figtree 700 | 18px |
| Body | `text-body` | Figtree 400 | 16px |
| Label | `text-label` | Figtree 600 | 14px |

- **Shrikhand is for names and Spanish.** Lesson names, page titles and every
  Spanish word the learner meets. Never set sentences in it, and never set it
  below 24px.
- **Figtree is for everything else.** It is the interface and the English.
- Sentence case everywhere. No all-caps labels.
- Mark Spanish text with `lang="es"` so screen readers pronounce it properly.
- New type roles must also be added to `src/lib/utils.ts`, or class merging
  will drop text colours next to them.

## Rhythm shapes

`src/lib/rhythm.ts` holds the patterns and `RhythmArt` draws them. Large beads
are hits, small beads are rests, and the polygon joins the hits.

Covers are derived from the lesson number: four sleeves and five rhythms give
twenty covers before one repeats. New lessons need no artwork.

While a lesson plays, a pulse travels round the beads in time with the pattern.
The pulse is decoration; the ring around it shows the real position.

## Shape, space and motion

- **Corners:** surfaces are 28px (`rounded-3xl`), covers and phrase cards 16px
  (`rounded-lg`), and every control is a full pill or circle.
- **Lines:** 2px. A full-strength line starts a section, a soft one divides rows.
- **Space:** Tailwind's 4px grid. `gutter` (20px) is the page margin on phones,
  and `touch` (44px) is the smallest tap target.
- **Motion:** `fast` 140ms for presses, `base` 280ms for content, `slow` 520ms
  for a sleeve flooding the screen. Everything stops under
  `prefers-reduced-motion`.
- **Icons:** Phosphor, bold weight; filled only for play, pause and lock.

## Components

All come from shadcn/ui in `src/components/ui`, restyled through tokens.

- **Button:** `default` for the one main action, `outline` for others, `ghost`
  for quiet ones, `destructive` only for the confirming button inside a dialog.
  Use `size="lg"` for the main action of a screen.
- **Card:** takes a `sleeve`, paper by default. Do not nest cards.
- **Lesson poster:** the one lesson to play now. There is only ever one.
  Long song titles use the display size instead of the poster size.
- **Track list:** the whole course as rows between lines, not as cards. The
  favourite songs and the song picker use the same rows.
- **Player:** the rhythm with one control at its centre and two ways
  back below it: "Replay word", or "Start again". While audio plays,
  everything else fades out but keeps its space, so the control never moves.
  "Show words" puts the word being taught where the title was: the Spanish at
  once, the English only after it is said. It is off until asked for.
- **Phrase card:** paper with an empty circle, or ink with a cross once marked.

## Layout

Phones come first: design at 390px and check at 320px. From 1024px the home
screen becomes two columns, with the poster on the left and the course on the
right. The player stays centred at every size.

Pages clear the notch and home indicator through the `safe-*` spacing tokens.

## Accessibility

- State is never colour alone: pair it with a glyph and words.
- Keyboard focus is a 3px outline in the text colour of the sleeve.
- Nothing changes by itself while someone may be reading it.
- Rhythm art is hidden from screen readers; the same facts are always in text.

## Voice

Short, warm and plain. Say what happens: "Nothing saves until you submit."
Let the Spanish bring the energy, so the interface does not need exclamation
marks.

## Beyond the app

For Instagram and other vertical formats (1080 by 1920): one lesson sleeve
full-bleed, the Spanish word in Shrikhand as large as it fits (200px and up),
the English in Figtree 700, a rhythm shape bleeding off one edge, and the
wordmark in ink or paper. Keep text clear of the shape's beads.
