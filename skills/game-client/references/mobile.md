# Phones

Read this when a player is on a phone, or before any phone or store build. Mobile Wallet Adapter,
Seeker and the Solana dApp Store belong to Solana Mobile's skills (`solana-mobile/solana-mobile-skills`):
use them when installed, and never copy their docs here.

## How friends arrive

Most shared links get opened on a phone.

| Where they open it | Wallet available? | What the game offers |
|---|---|---|
| A wallet app's in-app browser | Yes: the wallet is injected and Wallet Standard finds it | "Use my wallet (Devnet)", or guest |
| Android Chrome | Possibly, through Mobile Wallet Adapter | Guest; a wallet once Mobile Wallet Adapter is wired in and tested |
| iOS Safari and most other phone browsers | Usually none | Guest, plus "Open in your wallet app" |

- **"Open in your wallet app"** uses the wallet's own documented deep link, which opens a page inside
  the wallet's browser. Formats differ per wallet and change, so read the wallet's docs at the time.
- **Mobile Wallet Adapter** can be registered by the page as a Wallet Standard wallet on Android
  (Solana Mobile's packages do this), so the kernel sees it like any other wallet. Its compatibility
  with the kit version pinned in `stack.json` was not verified as of 2026-11-29: ask the Solana Mobile
  skills, and test it, before the kernel relies on it.
- **Guest play works in every phone browser.** Private tabs and some in-app browsers clear storage,
  which removes the guest; the guest screen says so in one line.

## Touch layout

- Touch-first: tap to place. When cells are smaller than 44 px, tap to select, then press a 44 px
  "Place here" button.
- Portrait-safe, with no sideways scrolling from 360 px wide.
- No controls that only work on hover.
- `touch-action: manipulation` on the board stops double-tap zoom; `overscroll-behavior: contain`
  stops a swipe on the board from reloading the page.
- Respect the notch and rounded corners (`viewport-fit=cover` with `env(safe-area-inset-*)`), and size
  full-height screens with `dvh` units rather than `100vh`.
- Text inputs use at least a 16 px font, so iOS doesn't zoom into them.

## Testing on a real phone

The dev server listens on this computer's own loopback address only, never on the local network, so a
phone can't reach it. Never change that to "make the phone work". Test on a phone with the devnet link
after `npm run share` has built and hosted it, before anyone else is invited (the playtest skill has the
checklist). Try it in at least one wallet app's in-app browser and in the phone's normal browser.

## App stores

Store rules are dated facts that change; `game-architect` keeps them, with the date each was checked.
Ask it before planning any store build. The safe shape for a store build is usually a chain-off build:
practice play with wallet and shop code removed. v0.1 has no store build target and no installable-app
manifest; the web link is the target.

## Native apps

React Native or Expo apps reach wallets through Mobile Wallet Adapter; follow the Solana Mobile
skills. A native app keeps the same rules: one kernel boundary, the network banner, the burner lock,
simulate before send, an explicit transaction version, and never a seed-phrase field.
