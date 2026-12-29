# Yugi-Draft

[Italiano](README.md) · **English**

Desktop deck builder for the Yu-Gi-Oh! **Progression Series**: open boxes on the YGOPRODeck pack simulator, import them into Yugi-Draft and build decks **only with the cards you found**, in an interface inspired by Master Duel. Decks are exported as `.ydk` to play them on MDPro3.

## Features

- **Profiles** for each series, each with its own collection, decks and banlist, which is also its format: every TCG banlist from 2002 to today, with the format's name (Goat, Edison, …), enforced or only shown, with a Traditional option.
- **Box import** of the YGOPRODeck simulator's `draft.ydk`, with a preview, set recognition and a history you can undo; the whole collection can also be deleted to start over, with a backup first.
- **Deck builder** with the same rules as the MDPro3 engine: owned copies, banlist limits, cards "treated as" another; drag and drop, undo/redo and keyboard shortcuts; the columns widen and narrow by dragging their dividers.
- Instant **search and filters** over about 15,000 cards, with Master Duel rarities.
- **Test hand, deck statistics** and opening hand **odds**.
- **Draft profiles** outside the Progression Series: Drafts in the style of YGOPRODeck's Master Duel Arena (1 to 5 cards of one rarity per pick, configurable weights and UR limit, Highlander) on the Goat and Edison **cubes** or your own, made from scratch, cloned or imported from CSV; rarities you can change per profile, the cards taken sorted as in the pool, with a preview on hover and statistics while you Draft, a pick-by-pick history, and a package with cubes, rarities and rules to hand to your opponent.
- **Guided tutorial** by Vael, an animated knight who shows every section on a practice profile, without touching your data.
- **`.ydk` export** that MDPro3 loads, and loading a `.ydk` as a deck.
- Card texts **in Italian** (the same as MDPro3) or English; interface in Italian or English.
- Works **offline** after the first download; automatic backups, image integrity check and signed **automatic updates**.

## Download

From the [Releases](https://github.com/TheDarkSword/yugi-draft/releases) page:

- **Windows 10/11** (x64): installer;
- **Linux** (x64): AppImage.

On the first start Yugi-Draft downloads the card database and the images (about 2 GB); the download resumes where it stopped if the program is closed.

## Development

Requirements: Node.js 26, pnpm 11, stable Rust (1.100 or later) and the [Tauri 2 system dependencies](https://v2.tauri.app/start/prerequisites/) (WebKitGTK 4.1 on Linux).

```sh
pnpm install
pnpm tauri dev                                    # run the program in development
pnpm test                                         # frontend tests
cargo test --workspace                            # Rust tests
pnpm lint && pnpm typecheck
```

- `src/`: React and TypeScript interface.
- `src-tauri/`: Rust backend (catalog, search, collections, decks, banlists, images, updates).
- `crates/tauri-plugin-tutorial/`: reusable tutorial plugin for Tauri apps, with progress saved in Rust and the step engine and overlay in TypeScript and React.
- Types shared between Rust and TypeScript are generated with [ts-rs](https://github.com/Aleph-Alpha/ts-rs) in `src/shared/bindings/`.

## Data sources

- Card data and images: [YGOPRODeck](https://ygoprodeck.com/), downloaded once and kept locally.
- Italian texts: the it-IT database of [mycard/ygopro-database](https://github.com/mycard/ygopro-database), the same as MDPro3.

## License

The code is released under the [MIT](LICENSE) license.

## Legal

Yu-Gi-Oh! is a trademark of Konami. Yugi-Draft is an unofficial project, not affiliated with or endorsed by Konami, and contains no material extracted from the games.
