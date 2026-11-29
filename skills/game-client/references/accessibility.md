# Accessibility: the contract, and how to keep it

Read this before you change the board, the HUD, timers, colours or any animation. The contract comes
from the template `SPEC.md` §5, and every change keeps all of it. The playtest skill checks it in a
real browser.

## The contract

| Rule | How to build it | How it's checked |
|---|---|---|
| Full keyboard play | Arrow keys move a visible focus cursor on the board; Enter or Space places. Tab reaches every DOM control in a sensible order, Escape closes dialogs, and nothing traps focus. | A whole match by keyboard only (playtest browser check) |
| `aria-live` move log | One polite live region, fed by the plain-English transaction log. Announce changes, not every poll. | Read the log after each move; a human does a screen-reader spot check |
| Shapes plus colours | X is a ring and O a diamond by default (renamed in `game.config.json`). Never identify a player by colour alone. | A greyscale screenshot still tells the players apart |
| Text contrast | At least 4.5:1. Large text (24 px, or about 18.7 px bold) and non-text parts (pieces, focus cursor, borders) at least 3:1. | `probes/page-probe.js` in the playtest skill; canvas text by eye |
| Touch targets | Every DOM button and link at least 44 × 44 px (`min-width`, `min-height`). | `probes/page-probe.js` |
| Visible countdown with a warning | Show the time left; warn once before the timeout, on screen and in the live region. | Let a turn run down in practice and on the local chain |
| Reduced motion | With `matchMedia('(prefers-reduced-motion: reduce)')`, no tweens at all: pieces appear in place. | Emulate reduced motion in the browser check |
| Nothing animates at rest | The Phaser loop sleeps while the board is still and wakes on input or a chain update. | `probes/idle-probe.js` in the playtest skill |
| Touch-first, portrait-safe | No sideways scrolling from 360 px wide. | Browser check at 360 px |

## Timers that are fair

- Use generous turn times. The default is 120 seconds, and a match copies its timer from the config,
  so a later config change never affects a running match.
- The deadline comes from the match account, set by the chain's clock. The device clock can be off,
  so estimate the gap between the two (for example by reading the block time of a recent slot) and
  show the corrected countdown.
- Never decide a timeout in the client. `claim_timeout` is what the chain checks.
- Warn early enough for a slow wallet popup. Some players need time to find and approve it.

## Canvas and screen readers

A canvas is invisible to screen readers, so:
- keep menus, buttons, the banner and the log in the DOM, never drawn on the canvas;
- give the focusable board an accessible name (for example `aria-label="Game board"`);
- describe moves in words, with coordinates ("Wizard 2 placed a diamond at column C, row 4");
- offer a "Read the board" button that announces the board row by row.

## Small boards on small phones

At 8 × 8 on a 360 px screen, cells end up under 44 px. When that happens: tap to select a cell, then
press a 44 px "Place here" button. The keyboard cursor keeps working the same way.

## Motion

- No idle tweens, pulsing badges or looping backgrounds. A waiting spinner runs only while a
  transaction is actually pending.
- Nothing flashes more than three times a second.
- With reduced motion, nothing slides, scales, shakes or fades: pieces and messages simply appear.

## Focus

- The focus outline is always visible, with at least 3:1 contrast against what's around it.
- Never remove an outline without putting a clear replacement in its place.
- After a dialog closes, focus returns to the control that opened it.

## What Claude can't check

Say so in the report, and ask the human when it matters:
- a real screen reader (VoiceOver on a Mac starts with Cmd+F5; NVDA is a free option on Windows);
- real colour-blind perception (a greyscale screenshot is only a stand-in);
- real motor and switch access.
