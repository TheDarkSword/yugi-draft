import { save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands, errorPayload } from "../../shared/api/commands";
import { useCardLanguage } from "../../shared/preferences";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { Popover } from "../../shared/ui/Popover";
import styles from "./DeckBar.module.css";
import { useDeckStore } from "./deckStore";
import { issueText } from "./deckText";

type Destination = "folder" | "saveAs";
type Ask = { kind: "invalid"; next: Destination } | { kind: "replace"; path: string };

const safeName = (name: string) => name.replace(/[<>:"/\\|?*]/g, "_").trim() || "deck";

export function ExportButton() {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const showNotice = useAppStore((state) => state.showNotice);
  const check = useDeckStore((state) => state.check);
  const cards = useDeckStore((state) => state.cards);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [menu, setMenu] = useState(false);

  const fail = (error: unknown) => {
    const { kind, message } = errorPayload(error);
    showNotice(t(`errors.${kind}`, { message }));
  };
  const written = (path: string) =>
    showNotice(t("deck.exported", { path }), {
      label: t("deck.openFolder"),
      run: () => void commands.revealExport(path).catch(fail),
    });

  const toFolder = async (overwrite: boolean) => {
    setAsk(null);
    const { deckId, flush } = useDeckStore.getState();
    if (deckId === null) return;
    try {
      await flush();
      const result = await commands.deckExport(deckId, overwrite);
      if (result.kind === "exists") setAsk({ kind: "replace", path: result.path });
      else written(result.path);
    } catch (error) {
      fail(error);
    }
  };

  const saveAs = async () => {
    setAsk(null);
    const { deckId, name, flush } = useDeckStore.getState();
    if (deckId === null) return;
    try {
      const { folder } = await commands.exportSettings();
      const separator = folder.includes("\\") ? "\\" : "/";
      const path = await save({
        defaultPath: `${folder}${separator}${safeName(name)}.ydk`,
        filters: [{ name: "YDK", extensions: ["ydk"] }],
      });
      if (!path) return;
      await flush();
      written(await commands.deckExportTo(deckId, path));
    } catch (error) {
      fail(error);
    }
  };

  const go = (destination: Destination) => {
    setMenu(false);
    if (check && !check.valid) setAsk({ kind: "invalid", next: destination });
    else void (destination === "folder" ? toFolder(false) : saveAs());
  };

  return (
    <>
      <div className={styles.split} data-tutorial="deck-export">
        <button type="button" className={styles.exportMain} onClick={() => go("folder")}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M12 15V3M7 8l5-5 5 5M4 20h16" />
          </svg>
          {t("deck.export")}
        </button>
        <Popover
          open={menu}
          onClose={() => setMenu(false)}
          label={t("deck.exportMore")}
          align="end"
          className={styles.exportMenu}
          trigger={
            <button
              type="button"
              className={styles.exportMore}
              aria-label={t("deck.exportMore")}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          }
        >
          <button type="button" className={styles.menuItem} onClick={() => go("saveAs")}>
            {t("deck.saveAs")}
          </button>
          <button
            type="button"
            className={styles.menuItem}
            onClick={() => {
              setMenu(false);
              commands.revealExport(null).catch(fail);
            }}
          >
            {t("settings.open")}
          </button>
        </Popover>
      </div>
      <ConfirmDialog
        open={ask?.kind === "invalid"}
        title={t("deck.exportInvalidTitle")}
        confirmLabel={t("deck.exportAnyway")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => {
          if (ask?.kind !== "invalid") return;
          void (ask.next === "folder" ? toFolder(false) : saveAs());
        }}
        onCancel={() => setAsk(null)}
      >
        <p className={styles.dialogText}>{t("deck.exportInvalidBody")}</p>
        <ul className={styles.dialogList}>
          {check?.issues.map((issue) => (
            <li key={JSON.stringify(issue)}>{issueText(issue, cards, t, cardsLanguage)}</li>
          ))}
        </ul>
      </ConfirmDialog>
      <ConfirmDialog
        open={ask?.kind === "replace"}
        title={t("deck.replaceTitle")}
        confirmLabel={t("deck.replace")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => void toFolder(true)}
        onCancel={() => setAsk(null)}
      >
        {ask?.kind === "replace" && t("deck.replaceBody", { path: ask.path })}
      </ConfirmDialog>
    </>
  );
}
