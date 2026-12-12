import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { ImportPreview } from "../../shared/bindings/ImportPreview";
import { formatDate, formatMonth } from "../../shared/format";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { NumberField } from "../../shared/ui/NumberField";
import { Columns, Panel, Stat } from "../../shared/ui/Panel";
import { TextField } from "../../shared/ui/TextField";
import { CardGrid } from "../cards/CardTile";
import { cardName } from "../cards/cardName";
import { Rarities } from "../cards/Rarities";
import styles from "./ImportScreen.module.css";

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

export function ImportScreen() {
  const { t, i18n } = useTranslation();
  const { profile, refresh, navigate, showNotice } = useAppStore();
  const pending = useAppStore((state) => state.pendingImport);
  const [path, setPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [setName, setSetName] = useState<string | null>(null);
  const [episode, setEpisode] = useState(1);
  const [note, setNote] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const load = useCallback(async (file: string) => {
    setError(undefined);
    setBusy(true);
    try {
      const result = await commands.importPreview(file);
      setPath(file);
      setPreview(result);
      setSetName(result.sets[0]?.name ?? null);
      setEpisode(result.suggestedEpisode);
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const { payload } = event;
        if (payload.type === "enter" || payload.type === "over") setDragging(true);
        else if (payload.type === "leave") setDragging(false);
        else {
          setDragging(false);
          const dropped = payload.paths.find((p) => p.toLowerCase().endsWith(".ydk"));
          if (dropped) void load(dropped);
        }
      })
      .then((unlisten) => {
        stop = unlisten;
      })
      .catch(() => {});
    return () => stop?.();
  }, [load]);

  useEffect(() => {
    if (!pending) return;
    useAppStore.setState({ pendingImport: null });
    void load(pending);
  }, [pending, load]);

  const choose = async () => {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "YDK", extensions: ["ydk"] }],
    });
    if (typeof picked === "string") await load(picked);
  };

  const confirm = async () => {
    if (!path || !preview) return;
    setBusy(true);
    setError(undefined);
    try {
      await commands.importConfirm({
        path,
        fileHash: preview.fileHash,
        setName,
        episode,
        note: note.trim() || null,
      });
      await refresh();
      navigate("collection");
      showNotice(t("import.done", { episode, cards: preview.copies }));
    } catch (reason) {
      setError(reason);
      setBusy(false);
    }
  };

  const guess = preview?.sets.find((s) => s.name === setName);

  const form = (
    <Panel title={t("import.title")}>
      {profile && <p className={styles.muted}>{t("import.profile", { name: profile.name })}</p>}
      {!preview && (
        <ol className={styles.steps} data-tutorial="import-steps">
          <li>{t("import.step1")}</li>
          <li>{t("import.step2")}</li>
          <li>{t("import.step3")}</li>
        </ol>
      )}
      <div
        className={styles.drop}
        data-dragging={dragging}
        data-loaded={preview !== null}
        data-tutorial="import-drop"
      >
        {preview && path ? (
          <div className={styles.file}>
            <strong>{fileName(path)}</strong>
            <span className={styles.muted}>
              {t("import.read", {
                copies: preview.copies,
                main: preview.main,
                extra: preview.extra,
              })}
            </span>
          </div>
        ) : (
          <span>{t("import.dropHere")}</span>
        )}
        <Button onClick={choose} disabled={busy}>
          {preview ? t("import.change") : t("import.choose")}
        </Button>
      </div>
      <ErrorMessage error={error} />

      {preview && (
        <>
          <fieldset className={styles.sets} data-tutorial="import-set">
            <legend>{t("import.set")}</legend>
            {preview.sets.map((set) => (
              <label key={set.name} className={styles.set} data-checked={set.name === setName}>
                <input
                  type="radio"
                  name="set"
                  checked={set.name === setName}
                  onChange={() => setSetName(set.name)}
                />
                <span>
                  {set.name} ({set.code})
                </span>
                <span className={styles.muted}>
                  {set.tcgDate ? formatMonth(set.tcgDate, i18n.language) : ""}
                </span>
              </label>
            ))}
            {guess && (
              <p className={styles.muted}>
                {t("import.covered", { covered: guess.covered, total: preview.copies })}
              </p>
            )}
          </fieldset>

          <div className={styles.row} data-tutorial="import-details">
            <div className={styles.field}>
              <span>{t("import.episode")}</span>
              <NumberField
                label={t("import.episode")}
                min={1}
                value={episode}
                onChange={setEpisode}
              />
            </div>
            <div className={`${styles.field} ${styles.grow}`}>
              <span>{t("import.note")}</span>
              <TextField
                aria-label={t("import.note")}
                value={note}
                maxLength={200}
                onChange={setNote}
              />
            </div>
          </div>

          <Checks preview={preview} />

          <div className={styles.buttons}>
            <Button onClick={() => navigate("collection")} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={confirm}
              disabled={busy}
              data-tutorial="import-confirm"
            >
              {t("import.confirm", { cards: preview.copies })}
            </Button>
          </div>
        </>
      )}
    </Panel>
  );

  if (!preview) return <div className={styles.start}>{form}</div>;

  return (
    <Columns>
      {form}
      <Panel title={t("import.preview")} tutorial="import-preview">
        <p className={styles.muted}>{t("import.previewHint")}</p>
        <div className={styles.stats}>
          <Stat value={preview.copies} label={t("import.stats.copies")} />
          <Stat value={preview.newCards} label={t("import.stats.new")} />
          <Stat value={preview.copies - preview.newCards} label={t("import.stats.duplicates")} />
          <Stat value={preview.collectionAfter} label={t("import.stats.after")} />
        </div>
        <Rarities counts={preview.rarity} />
        <CardGrid cards={preview.cards} />
      </Panel>
    </Columns>
  );
}

function Checks({ preview }: { preview: ImportPreview }) {
  const { t, i18n } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const example = preview.cards.find((c) => c.id === preview.alternativeExample);
  return (
    <ul className={styles.checks}>
      <li data-tone={preview.alreadyImported ? "warning" : "ok"}>
        {preview.alreadyImported
          ? t("import.checks.already", {
              episode: preview.alreadyImported.episode,
              date: formatDate(preview.alreadyImported.at, i18n.language),
            })
          : t("import.checks.notAlready")}
      </li>
      <li data-tone={preview.unknownCodes.length > 0 ? "warning" : "ok"}>
        {preview.unknownCodes.length > 0
          ? t("import.checks.unknown", {
              count: preview.unknownCodes.length,
              codes: preview.unknownCodes.join(", "),
            })
          : t("import.checks.noUnknown")}
      </li>
      {preview.alternativeCopies > 0 && (
        <li data-tone="ok">
          {t("import.checks.alternatives", {
            count: preview.alternativeCopies,
            example: example ? cardName(example, cardsLanguage) : "",
          })}
        </li>
      )}
      {preview.missingImages > 0 && (
        <li data-tone="info">{t("import.checks.images", { count: preview.missingImages })}</li>
      )}
    </ul>
  );
}
