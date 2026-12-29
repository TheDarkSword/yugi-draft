# Yugi-Draft

**Italiano** · [English](README.en.md)

Deck builder desktop per la **Progression Series** di Yu-Gi-Oh!: apri i box sul simulatore di buste di YGOPRODeck, importali in Yugi-Draft e costruisci i deck **solo con le carte che hai trovato**, con un'interfaccia ispirata a Master Duel. I deck si esportano in `.ydk` per giocarli su MDPro3.

## Funzionalità

- **Profili** per ogni serie, ciascuno con la sua collezione, i suoi deck e la sua banlist, che è anche il formato: tutte le banlist TCG dal 2002 a oggi, con il nome del formato (Goat, Edison, …), applicate in modo forzato o solo visivo e con l'opzione Traditional.
- **Import dei box** `draft.ydk` del simulatore di YGOPRODeck, con anteprima, riconoscimento del set e storico annullabile; la collezione si può anche eliminare tutta per ricominciare, con un backup prima.
- **Deck builder** con le stesse regole del motore di MDPro3: copie possedute, limiti della banlist, carte "considerate come" un'altra; trascinamento, annulla/ripeti e scorciatoie da tastiera; le colonne si allargano e si stringono trascinando i divisori.
- **Ricerca e filtri** istantanei su circa 15.000 carte, con le rarità di Master Duel.
- **Pescata di prova, statistiche** del deck e **probabilità** della mano iniziale.
- **Profili Draft** fuori dalla Progression Series: Draft in stile Master Duel Arena di YGOPRODeck (da 1 a 5 carte della stessa rarità a ogni scelta, pesi e limite di UR configurabili, Highlander) sui **cubi** Goat ed Edison o su cubi tuoi, creati da zero, clonati o importati in CSV; rarità modificabili per profilo, carte prese ordinate come nel pool con anteprima al passaggio del mouse e statistiche mentre drafti, storico scelta per scelta, e un pacchetto con cubi, rarità e regole da passare allo sfidante.
- **Tutorial guidato** da Vael, un cavaliere animato che mostra ogni sezione su un profilo di prova, senza toccare i tuoi dati.
- **Export `.ydk`** compatibile con MDPro3 e caricamento di un `.ydk` come deck.
- Testi delle carte **in italiano** (gli stessi di MDPro3) o in inglese; interfaccia in italiano o in inglese.
- Funziona **offline** dopo il primo download; backup automatici, verifica dell'integrità delle immagini e **aggiornamenti automatici** firmati.

## Download

Dalla pagina [Releases](https://github.com/TheDarkSword/yugi-draft/releases):

- **Windows 10/11** (x64): installer;
- **Linux** (x64): AppImage.

Al primo avvio Yugi-Draft scarica il database delle carte e le immagini (circa 2 GB); il download riprende da dove si era fermato se il programma viene chiuso.

## Sviluppo

Requisiti: Node.js 26, pnpm 11, Rust stabile (1.100 o successivo) e le [dipendenze di sistema di Tauri 2](https://v2.tauri.app/start/prerequisites/) (su Linux WebKitGTK 4.1).

```sh
pnpm install
pnpm tauri dev                                    # avvia il programma in sviluppo
pnpm test                                         # test del frontend
cargo test --workspace                            # test di Rust
pnpm lint && pnpm typecheck
```

- `src/`: interfaccia in React e TypeScript.
- `src-tauri/`: backend in Rust (catalogo, ricerca, collezioni, deck, banlist, immagini, aggiornamenti).
- `crates/tauri-plugin-tutorial/`: plugin riutilizzabile per i tutorial delle app Tauri, con il salvataggio dei progressi in Rust e il motore dei passi e l'overlay in TypeScript e React.
- I tipi condivisi tra Rust e TypeScript sono generati con [ts-rs](https://github.com/Aleph-Alpha/ts-rs) in `src/shared/bindings/`.

## Fonti dei dati

- Dati e immagini delle carte: [YGOPRODeck](https://ygoprodeck.com/), scaricati una volta e conservati in locale.
- Testi italiani: database it-IT di [mycard/ygopro-database](https://github.com/mycard/ygopro-database), gli stessi di MDPro3.

## Licenza

Il codice è distribuito con licenza [MIT](LICENSE).

## Note legali

Yu-Gi-Oh! è un marchio di Konami. Yugi-Draft è un progetto non ufficiale, non affiliato né approvato da Konami, e non contiene materiale estratto dai giochi.
