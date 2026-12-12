import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { CardEntry } from "../../shared/bindings/CardEntry";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Panel } from "../../shared/ui/Panel";
import { TextField } from "../../shared/ui/TextField";
import { cardName } from "../cards/cardName";
import styles from "./CollectionScreen.module.css";

const SEARCH_DELAY_MS = 150;

export function ManualChange({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CardEntry[]>([]);
  const [card, setCard] = useState<CardEntry | null>(null);
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    if (card || query.trim().length < 2) {
      setResults([]);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      commands
        .cardsFind(query)
        .then((found) => current && setResults(found))
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, card]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!card || qty === 0) return;
    try {
      setError(undefined);
      await commands.manualChange(card.id, qty, reason.trim() || null);
      setCard(null);
      setQuery("");
      setQty(1);
      setReason("");
      await onDone();
    } catch (reason) {
      setError(reason);
    }
  };

  const owned = card?.qty ?? 0;

  return (
    <Panel title={t("collection.manualTitle")} tutorial="manual-change">
      <p className={styles.muted}>{t("collection.manualHint")}</p>
      <form className={styles.manual} onSubmit={submit}>
        {card ? (
          <div className={styles.picked}>
            <span>
              <strong>{cardName(card, cardsLanguage)}</strong>
              <span className={styles.muted}> · {t("collection.owned", { count: owned })}</span>
            </span>
            <Button variant="ghost" onClick={() => setCard(null)}>
              {t("collection.changeCard")}
            </Button>
          </div>
        ) : (
          <div className={styles.search}>
            <TextField
              aria-label={t("collection.searchCard")}
              placeholder={t("collection.searchCard")}
              clearLabel={t("search.clearText")}
              value={query}
              onChange={setQuery}
            />
            {results.length > 0 && (
              <ul className={styles.results}>
                {results.map((found) => (
                  <li key={found.id}>
                    <button type="button" onClick={() => setCard(found)}>
                      <span>{cardName(found, cardsLanguage)}</span>
                      <span className={styles.muted}>
                        {t("collection.owned", { count: found.qty })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className={styles.stepper}>
          <Button
            aria-label="−"
            onClick={() => setQty((q) => Math.max(-owned, q - 1))}
            disabled={!card}
          >
            −
          </Button>
          <output aria-live="polite">{qty > 0 ? `+${qty}` : qty}</output>
          <Button aria-label="+" onClick={() => setQty((q) => q + 1)} disabled={!card}>
            +
          </Button>
          <TextField
            className={styles.reason}
            placeholder={t("collection.reason")}
            aria-label={t("collection.reason")}
            value={reason}
            maxLength={200}
            onChange={setReason}
          />
        </div>
        <ErrorMessage error={error} />
        <Button type="submit" variant="primary" disabled={!card || qty === 0}>
          {t("collection.record")}
        </Button>
      </form>
    </Panel>
  );
}
