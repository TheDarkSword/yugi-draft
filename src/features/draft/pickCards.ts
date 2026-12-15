import { useEffect, useMemo, useRef, useState } from "react";
import { commands } from "../../shared/api/commands";
import { type DeckStats, deckStats } from "../analysis/stats";
import type { Cards } from "../decks/deckRules";

type Taken = { cardId: number; extra: boolean };

/** The cards taken so far and their statistics, fetching only the cards it has not seen yet. */
export function usePickCards(picks: readonly Taken[]): { cards: Cards; stats: DeckStats } {
  const [cards, setCards] = useState<Cards>({});
  const asked = useRef(new Set<number>());

  useEffect(() => {
    const missing = [...new Set(picks.map((pick) => pick.cardId))].filter(
      (id) => !asked.current.has(id),
    );
    if (missing.length === 0) return;
    for (const id of missing) asked.current.add(id);
    commands
      .deckCards(missing)
      .then((found) =>
        setCards((current) => {
          const next = { ...current };
          for (const card of found) next[card.id] = card;
          return next;
        }),
      )
      .catch(() => {
        for (const id of missing) asked.current.delete(id);
      });
  }, [picks]);

  const stats = useMemo(
    () =>
      deckStats(
        {
          main: picks.filter((pick) => !pick.extra).map((pick) => pick.cardId),
          extra: picks.filter((pick) => pick.extra).map((pick) => pick.cardId),
          side: [],
        },
        cards,
      ),
    [picks, cards],
  );
  return { cards, stats };
}
